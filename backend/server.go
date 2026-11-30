package backend

import (
	"database/sql"
	"encoding/json"
	"errors"
	"flag"
	"io"
	"io/fs"
	"log"
	"mime"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"

	_ "modernc.org/sqlite"

	"pilla-ai/frontend"
	"pilla-ai/shared"
)

type server struct {
	db            *sql.DB
	products      map[string]shared.Product
	secureCookies bool
}

// Run starts the HTTP server using the command-line flags.
func Run() {
	addr := flag.String("addr", "127.0.0.1:8080", "HTTP listen address")
	dbPath := flag.String("db", "data/pilla.sqlite", "SQLite database file")
	secureCookies := flag.Bool("secure-cookies", false, "require HTTPS for cookies behind a TLS proxy")
	flag.Parse()

	db, err := openDB(*dbPath)
	if err != nil {
		log.Fatal(err)
	}
	defer db.Close()
	products, err := shared.LoadProducts()
	if err != nil {
		log.Fatal(err)
	}
	app := &server{db: db, products: products, secureCookies: *secureCookies}
	httpServer := &http.Server{
		Addr: *addr, Handler: app.routes(),
		ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 10 * time.Second,
		WriteTimeout: 15 * time.Second, IdleTimeout: 60 * time.Second,
	}
	log.Printf("PILLA AI: http://%s (SQLite: %s)", *addr, *dbPath)
	if err := httpServer.ListenAndServe(); err != nil {
		log.Fatal(err)
	}
}

func openDB(path string) (*sql.DB, error) {
	if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
		return nil, err
	}
	db, err := sql.Open("sqlite", path)
	if err != nil {
		return nil, err
	}
	// Serialize the short read-modify-write transactions against the local file.
	db.SetMaxOpenConns(1)
	_, err = db.Exec(`
		PRAGMA busy_timeout = 5000;
		PRAGMA foreign_keys = ON;
		CREATE TABLE IF NOT EXISTS users (
			id INTEGER PRIMARY KEY,
			name TEXT NOT NULL,
			email TEXT NOT NULL UNIQUE,
			salt BLOB NOT NULL,
			password_hash BLOB NOT NULL,
			commerce TEXT NOT NULL DEFAULT '{}'
		);
		CREATE TABLE IF NOT EXISTS sessions (
			token_hash BLOB PRIMARY KEY,
			user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
			expires_at INTEGER NOT NULL
		);
		CREATE INDEX IF NOT EXISTS sessions_expiration ON sessions(expires_at);
		CREATE TABLE IF NOT EXISTS tickets (
			id TEXT PRIMARY KEY,
			user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
			guest_hash BLOB,
			email TEXT NOT NULL,
			message TEXT NOT NULL,
			created_at INTEGER NOT NULL
		);
		CREATE INDEX IF NOT EXISTS tickets_user ON tickets(user_id, created_at);
		CREATE INDEX IF NOT EXISTS tickets_guest ON tickets(guest_hash, email);
	`)
	if err != nil {
		db.Close()
		return nil, err
	}
	return db, nil
}

func (s *server) routes() http.Handler {
	api := http.NewServeMux()
	api.HandleFunc("POST /api/register", s.register)
	api.HandleFunc("POST /api/login", s.login)
	api.HandleFunc("POST /api/logout", s.logout)
	api.HandleFunc("GET /api/session", s.session)
	api.HandleFunc("GET /api/profile", s.getProfile)
	api.HandleFunc("PUT /api/cart", s.putCart)
	api.HandleFunc("DELETE /api/cart/{id}", s.deleteCartItem)
	api.HandleFunc("PUT /api/favorites/{id}", s.putFavorite)
	api.HandleFunc("POST /api/orders", s.createOrder)
	api.HandleFunc("POST /api/orders/{id}/repeat", s.repeatOrder)
	api.HandleFunc("PUT /api/renewals", s.putRenewal)
	api.HandleFunc("POST /api/tickets", s.createTicket)
	api.HandleFunc("/api/", func(w http.ResponseWriter, r *http.Request) {
		writeError(w, http.StatusNotFound, "Запрос не найден.")
	})
	protectedAPI := http.NewCrossOriginProtection().Handler(api)
	mux := http.NewServeMux()
	mux.HandleFunc("/api/", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		protectedAPI.ServeHTTP(w, r)
	})
	mux.Handle("GET /shared/products.js", http.StripPrefix("/shared/", http.FileServerFS(shared.Catalog)))
	static := http.FileServerFS(frontend.Files)
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			w.Header().Set("Allow", "GET, HEAD")
			http.Error(w, "Method Not Allowed", http.StatusMethodNotAllowed)
			return
		}
		name := strings.TrimPrefix(r.URL.Path, "/")
		if name == "" {
			name = "index.html"
		}
		if info, err := fs.Stat(frontend.Files, name); err != nil || info.IsDir() {
			http.NotFound(w, r)
			return
		}
		static.ServeHTTP(w, r)
	})
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Content-Type-Options", "nosniff")
		mux.ServeHTTP(w, r)
	})
}

func readJSON(w http.ResponseWriter, r *http.Request, value any) bool {
	mediaType, _, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if err != nil || mediaType != "application/json" {
		writeError(w, http.StatusUnsupportedMediaType, "Отправьте данные в формате JSON.")
		return false
	}
	decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, 16<<10))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(value); err != nil || decoder.Decode(new(any)) != io.EOF {
		writeError(w, http.StatusBadRequest, "Проверьте отправленные данные.")
		return false
	}
	return true
}

func writeJSON(w http.ResponseWriter, status int, value any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(value)
}

func writeError(w http.ResponseWriter, status int, message string) {
	writeJSON(w, status, map[string]string{"error": message})
}

type requestError struct {
	status  int
	message string
}

func (e requestError) Error() string { return e.message }

func respondError(w http.ResponseWriter, err error) {
	var clientError requestError
	if errors.As(err, &clientError) {
		writeError(w, clientError.status, clientError.message)
		return
	}
	log.Print(err)
	writeError(w, http.StatusInternalServerError, "Ошибка сервера. Попробуйте ещё раз.")
}
