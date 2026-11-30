package backend

import (
	"crypto/pbkdf2"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"database/sql"
	"errors"
	"net/http"
	"net/mail"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"
)

const (
	sessionCookie = "pilla_session"
	guestCookie   = "pilla_guest"
	cookieLife    = 30 * 24 * time.Hour
)

var loginRequired = requestError{http.StatusUnauthorized, "Войдите в аккаунт."}

type profile struct {
	ID    int64  `json:"id"`
	Name  string `json:"name"`
	Email string `json:"email"`
}

func validEmail(email string) bool {
	if email == "" || utf8.RuneCountInString(email) > 120 {
		return false
	}
	address, err := mail.ParseAddress(email)
	return err == nil && address.Address == email && address.Name == ""
}

func passwordHash(password string, salt []byte) ([]byte, error) {
	return pbkdf2.Key(sha256.New, password, salt, 600000, 32)
}

func tokenHash(token string) []byte {
	hash := sha256.Sum256([]byte(token))
	return hash[:]
}

func requestToken(r *http.Request, name string) string {
	cookie, err := r.Cookie(name)
	if err != nil {
		return ""
	}
	return cookie.Value
}

func (s *server) setCookie(w http.ResponseWriter, r *http.Request, name, token string) {
	maxAge := int(cookieLife / time.Second)
	if token == "" {
		maxAge = -1
	}
	http.SetCookie(w, &http.Cookie{
		Name: name, Value: token, Path: "/", MaxAge: maxAge,
		HttpOnly: true, Secure: s.secureCookies || r.TLS != nil, SameSite: http.SameSiteLaxMode,
	})
}

func (s *server) register(w http.ResponseWriter, r *http.Request) {
	var input struct {
		Name     string `json:"name"`
		Email    string `json:"email"`
		Password string `json:"password"`
		Confirm  string `json:"confirm"`
	}
	if !readJSON(w, r, &input) {
		return
	}
	name := strings.TrimSpace(input.Name)
	email := strings.ToLower(strings.TrimSpace(input.Email))
	switch {
	case utf8.RuneCountInString(name) < 2 || utf8.RuneCountInString(name) > 80:
		writeError(w, http.StatusBadRequest, "Введите имя длиной от 2 до 80 символов.")
		return
	case !validEmail(email):
		writeError(w, http.StatusBadRequest, "Проверьте адрес электронной почты.")
		return
	case utf8.RuneCountInString(input.Password) < 8 || utf8.RuneCountInString(input.Password) > 128:
		writeError(w, http.StatusBadRequest, "Введите пароль длиной от 8 до 128 символов.")
		return
	case input.Password != input.Confirm:
		writeError(w, http.StatusBadRequest, "Пароли должны совпадать.")
		return
	}
	var salt [16]byte
	rand.Read(salt[:])
	hash, err := passwordHash(input.Password, salt[:])
	if err != nil {
		respondError(w, err)
		return
	}
	ctx := r.Context()
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		respondError(w, err)
		return
	}
	defer tx.Rollback()
	p := profile{Name: name, Email: email}
	err = tx.QueryRowContext(ctx, `INSERT INTO users (name, email, salt, password_hash) VALUES (?, ?, ?, ?)
		ON CONFLICT(email) DO NOTHING RETURNING id`, name, email, salt[:], hash).Scan(&p.ID)
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusConflict, "Аккаунт с этим email уже есть. Войдите с вашим паролем.")
		return
	}
	if err != nil {
		respondError(w, err)
		return
	}
	s.startSession(w, r, tx, p, http.StatusCreated)
}

func (s *server) login(w http.ResponseWriter, r *http.Request) {
	var input struct {
		Email    string `json:"email"`
		Password string `json:"password"`
	}
	if !readJSON(w, r, &input) {
		return
	}
	p := profile{Email: strings.ToLower(strings.TrimSpace(input.Email))}
	if !validEmail(p.Email) || input.Password == "" || utf8.RuneCountInString(input.Password) > 128 {
		writeError(w, http.StatusUnauthorized, "Проверьте email и пароль.")
		return
	}
	ctx := r.Context()
	var salt, expected []byte
	err := s.db.QueryRowContext(ctx, `SELECT id, name, salt, password_hash FROM users WHERE email = ?`, p.Email).
		Scan(&p.ID, &p.Name, &salt, &expected)
	if errors.Is(err, sql.ErrNoRows) {
		// Do the same amount of password hashing for an unknown account.
		salt = make([]byte, 16)
	} else if err != nil {
		respondError(w, err)
		return
	}
	hash, err := passwordHash(input.Password, salt)
	if err != nil {
		respondError(w, err)
		return
	}
	if subtle.ConstantTimeCompare(expected, hash) != 1 {
		writeError(w, http.StatusUnauthorized, "Проверьте email и пароль.")
		return
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		respondError(w, err)
		return
	}
	defer tx.Rollback()
	s.startSession(w, r, tx, p, http.StatusOK)
}

func (s *server) startSession(w http.ResponseWriter, r *http.Request, tx *sql.Tx, p profile, status int) {
	ctx := r.Context()
	now := time.Now()
	oldToken := tokenHash(requestToken(r, sessionCookie))
	if _, err := tx.ExecContext(ctx, `DELETE FROM sessions WHERE expires_at <= ? OR token_hash = ?`, now.Unix(), oldToken); err != nil {
		respondError(w, err)
		return
	}
	token := rand.Text()
	if _, err := tx.ExecContext(ctx, `INSERT INTO sessions VALUES (?, ?, ?)`, tokenHash(token), p.ID, now.Add(cookieLife).Unix()); err != nil {
		respondError(w, err)
		return
	}
	if guest := requestToken(r, guestCookie); guest != "" {
		_, err := tx.ExecContext(ctx, `UPDATE tickets SET user_id = ?, guest_hash = NULL
			WHERE guest_hash = ? AND email = ? AND user_id IS NULL`, p.ID, tokenHash(guest), p.Email)
		if err != nil {
			respondError(w, err)
			return
		}
	}
	if err := tx.Commit(); err != nil {
		respondError(w, err)
		return
	}
	s.setCookie(w, r, sessionCookie, token)
	writeJSON(w, status, p)
}

func (s *server) logout(w http.ResponseWriter, r *http.Request) {
	if token := requestToken(r, sessionCookie); token != "" {
		if _, err := s.db.ExecContext(r.Context(), `DELETE FROM sessions WHERE token_hash = ?`, tokenHash(token)); err != nil {
			respondError(w, err)
			return
		}
	}
	s.setCookie(w, r, sessionCookie, "")
	w.WriteHeader(http.StatusNoContent)
}

func (s *server) findProfile(r *http.Request) (profile, error) {
	var p profile
	if token := requestToken(r, sessionCookie); token != "" {
		err := s.db.QueryRowContext(r.Context(), `SELECT users.id, users.name, users.email FROM sessions
			JOIN users ON users.id = sessions.user_id WHERE token_hash = ? AND expires_at > ?`, tokenHash(token), time.Now().Unix()).
			Scan(&p.ID, &p.Name, &p.Email)
		if !errors.Is(err, sql.ErrNoRows) {
			return p, err
		}
	}
	return p, loginRequired
}

func checkExpectedProfile(r *http.Request, p profile) error {
	if expected := r.Header.Get("X-Pilla-Profile"); expected != "" && expected != strconv.FormatInt(p.ID, 10) {
		return requestError{http.StatusPreconditionFailed, "Аккаунт изменился. Обновите страницу."}
	}
	return nil
}

func (s *server) session(w http.ResponseWriter, r *http.Request) {
	p, err := s.findProfile(r)
	if errors.Is(err, loginRequired) {
		writeJSON(w, http.StatusOK, accountSummary{Cart: []cartItem{}, Favorites: []string{}})
		return
	}
	if err != nil {
		respondError(w, err)
		return
	}
	state, err := s.loadCommerce(r.Context(), s.db, p.ID)
	if err != nil {
		respondError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, state.summary(&p))
}
