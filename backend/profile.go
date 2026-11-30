package backend

import (
	"crypto/rand"
	"errors"
	"fmt"
	"net/http"
	"sort"
	"strings"
	"time"
	"unicode/utf8"
)

type subscription struct {
	Key       string    `json:"key"`
	Item      orderItem `json:"item"`
	OrderID   string    `json:"orderId"`
	Automatic bool      `json:"automatic"`
	End       time.Time `json:"end"`
	Days      int64     `json:"days"`
	anchorDay int
}

func billingMonths(term string) int {
	if term == "year" {
		return 12
	}
	return 1
}

func addBillingMonths(date time.Time, months, anchorDay int) time.Time {
	first := date.AddDate(0, 0, 1-date.Day()).AddDate(0, months, 0)
	lastDay := first.AddDate(0, 1, -1).Day()
	return first.AddDate(0, 0, min(anchorDay, lastDay)-1)
}

func activeSubscriptions(state commerce, now time.Time) []subscription {
	rows := []subscription{}
	for _, order := range state.Orders {
		for index, item := range order.Items {
			key := fmt.Sprintf("%s:%d", order.ID, index)
			settings := state.Renewals[key]
			months := billingMonths(item.Term)
			anchorDay := order.Date.Day()
			end := addBillingMonths(order.Date, months, anchorDay)
			if settings.End.After(end) {
				end = settings.End
			}
			if settings.Automatic && !end.After(now) {
				elapsedMonths := (now.Year()-end.Year())*12 + int(now.Month()-end.Month())
				periods := max(1, elapsedMonths/months)
				next := addBillingMonths(end, periods*months, anchorDay)
				if !next.After(now) {
					next = addBillingMonths(end, (periods+1)*months, anchorDay)
				}
				end = next
			}
			if end.After(now) {
				days := int64((end.Sub(now)-1)/(24*time.Hour)) + 1
				rows = append(rows, subscription{
					Key: key, Item: item, OrderID: order.ID, Automatic: settings.Automatic,
					End: end, Days: days, anchorDay: anchorDay,
				})
			}
		}
	}
	sort.SliceStable(rows, func(i, j int) bool { return rows[i].End.Before(rows[j].End) })
	return rows
}

func (s *server) putRenewal(w http.ResponseWriter, r *http.Request) {
	var input struct {
		Key       string `json:"key"`
		Automatic *bool  `json:"automatic"`
	}
	if !readJSON(w, r, &input) {
		return
	}
	if input.Key == "" || input.Automatic == nil {
		writeError(w, http.StatusBadRequest, "Проверьте настройки продления.")
		return
	}
	now := time.Now().UTC()
	summary, state, err := s.updateCommerce(r, func(state *commerce) error {
		for _, row := range activeSubscriptions(*state, now) {
			if row.Key == input.Key {
				state.Renewals[row.Key] = renewal{Automatic: *input.Automatic, End: row.End}
				return nil
			}
		}
		return requestError{http.StatusNotFound, "Активная подписка не найдена."}
	})
	if err != nil {
		respondError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, struct {
		accountSummary
		subscriptionOverview
	}{summary, buildSubscriptionOverview(state, now)})
}

type ticket struct {
	ID      string    `json:"id"`
	Message string    `json:"message"`
	Date    time.Time `json:"date"`
}

func (s *server) createTicket(w http.ResponseWriter, r *http.Request) {
	var input struct {
		Email   string `json:"email"`
		Message string `json:"message"`
	}
	if !readJSON(w, r, &input) {
		return
	}
	email := strings.ToLower(strings.TrimSpace(input.Email))
	message := strings.TrimSpace(input.Message)
	if !validEmail(email) {
		writeError(w, http.StatusBadRequest, "Проверьте адрес электронной почты.")
		return
	}
	if n := utf8.RuneCountInString(message); n < 5 || n > 1500 {
		writeError(w, http.StatusBadRequest, "Введите сообщение длиной от 5 до 1500 символов.")
		return
	}
	p, err := s.findProfile(r)
	var userID any
	var guestHash []byte
	var newGuestToken string
	switch {
	case err == nil:
		userID = p.ID
	case errors.Is(err, loginRequired):
		token := requestToken(r, guestCookie)
		if token == "" {
			newGuestToken = rand.Text()
			token = newGuestToken
		}
		guestHash = tokenHash(token)
	default:
		respondError(w, err)
		return
	}
	if err := checkExpectedProfile(r, p); err != nil {
		respondError(w, err)
		return
	}
	id := rand.Text()[:12]
	_, err = s.db.ExecContext(r.Context(), `INSERT INTO tickets (id, user_id, guest_hash, email, message, created_at)
		VALUES (?, ?, ?, ?, ?, ?)`, id, userID, guestHash, email, message, time.Now().UnixMilli())
	if err != nil {
		respondError(w, err)
		return
	}
	if newGuestToken != "" {
		s.setCookie(w, r, guestCookie, newGuestToken)
	}
	writeJSON(w, http.StatusCreated, struct {
		ID    string `json:"id"`
		Guest bool   `json:"guest"`
	}{id, userID == nil})
}

func (s *server) getProfile(w http.ResponseWriter, r *http.Request) {
	p, err := s.findProfile(r)
	if err != nil {
		respondError(w, err)
		return
	}
	state, err := s.loadCommerce(r.Context(), s.db, p.ID)
	if err != nil {
		respondError(w, err)
		return
	}
	rows, err := s.db.QueryContext(r.Context(), `SELECT id, message, created_at FROM tickets
		WHERE user_id = ? ORDER BY created_at DESC, rowid DESC`, p.ID)
	if err != nil {
		respondError(w, err)
		return
	}
	defer rows.Close()
	tickets := []ticket{}
	for rows.Next() {
		var entry ticket
		var createdAt int64
		if err := rows.Scan(&entry.ID, &entry.Message, &createdAt); err != nil {
			respondError(w, err)
			return
		}
		entry.Date = time.UnixMilli(createdAt).UTC()
		tickets = append(tickets, entry)
	}
	if err := rows.Err(); err != nil {
		respondError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, struct {
		accountSummary
		subscriptionOverview
		Orders  []order  `json:"orders"`
		Tickets []ticket `json:"tickets"`
	}{state.summary(&p), buildSubscriptionOverview(state, time.Now().UTC()), state.Orders, tickets})
}
