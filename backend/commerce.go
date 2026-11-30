package backend

import (
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/json"
	"net/http"
	"slices"
	"strings"
	"time"
)

type cartItem struct {
	ID   string `json:"id"`
	Term string `json:"term"`
}

type orderItem struct {
	cartItem
	Name  string `json:"name"`
	Price int    `json:"price"`
}

type order struct {
	ID    string      `json:"id"`
	Email string      `json:"email"`
	Date  time.Time   `json:"date"`
	Total int         `json:"total"`
	Items []orderItem `json:"items"`
}

type renewal struct {
	Automatic bool      `json:"automatic"`
	End       time.Time `json:"end"`
}

type commerce struct {
	Cart      []cartItem         `json:"cart"`
	Favorites []string           `json:"favorites"`
	Orders    []order            `json:"orders"`
	Renewals  map[string]renewal `json:"renewals"`
}

type accountSummary struct {
	Profile   *profile   `json:"profile"`
	Cart      []cartItem `json:"cart"`
	Favorites []string   `json:"favorites"`
}

func (state commerce) summary(p *profile) accountSummary {
	return accountSummary{Profile: p, Cart: state.Cart, Favorites: state.Favorites}
}

type commerceReader interface {
	QueryRowContext(context.Context, string, ...any) *sql.Row
}

func (s *server) loadCommerce(ctx context.Context, db commerceReader, userID int64) (commerce, error) {
	state := commerce{Cart: []cartItem{}, Favorites: []string{}, Orders: []order{}, Renewals: map[string]renewal{}}
	var data string
	if err := db.QueryRowContext(ctx, `SELECT commerce FROM users WHERE id = ?`, userID).Scan(&data); err != nil {
		return state, err
	}
	if err := json.Unmarshal([]byte(data), &state); err != nil {
		return state, err
	}
	state.Cart = slices.DeleteFunc(state.Cart, func(line cartItem) bool {
		_, exists := s.products[line.ID]
		return !exists
	})
	return state, nil
}

func (s *server) updateCommerce(r *http.Request, change func(*commerce) error) (accountSummary, commerce, error) {
	p, err := s.findProfile(r)
	if err != nil {
		return accountSummary{}, commerce{}, err
	}
	if err := checkExpectedProfile(r, p); err != nil {
		return accountSummary{}, commerce{}, err
	}
	ctx := r.Context()
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return accountSummary{}, commerce{}, err
	}
	defer tx.Rollback()
	state, err := s.loadCommerce(ctx, tx, p.ID)
	if err != nil {
		return accountSummary{}, commerce{}, err
	}
	if err := change(&state); err != nil {
		return accountSummary{}, commerce{}, err
	}
	data, err := json.Marshal(state)
	if err != nil {
		return accountSummary{}, commerce{}, err
	}
	if _, err := tx.ExecContext(ctx, `UPDATE users SET commerce = ? WHERE id = ?`, string(data), p.ID); err != nil {
		return accountSummary{}, commerce{}, err
	}
	return state.summary(&p), state, tx.Commit()
}

func (s *server) changeCartOrFavorites(w http.ResponseWriter, r *http.Request, change func(*commerce) error) {
	result, _, err := s.updateCommerce(r, change)
	if err != nil {
		respondError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, result)
}

func mergeCartItems(cart, items []cartItem, keepExisting bool) []cartItem {
	for _, item := range items {
		index := slices.IndexFunc(cart, func(line cartItem) bool { return line.ID == item.ID })
		if index < 0 {
			cart = append(cart, item)
		} else if !keepExisting {
			cart[index] = item
		}
	}
	return cart
}

func (s *server) putCart(w http.ResponseWriter, r *http.Request) {
	var input struct {
		Items        []cartItem `json:"items"`
		KeepExisting bool       `json:"keepExisting"`
	}
	if !readJSON(w, r, &input) {
		return
	}
	if len(input.Items) == 0 || len(input.Items) > len(s.products) {
		writeError(w, http.StatusBadRequest, "Выберите подписки для корзины.")
		return
	}
	for _, item := range input.Items {
		if _, ok := s.products[item.ID]; !ok || (item.Term != "month" && item.Term != "year") {
			writeError(w, http.StatusBadRequest, "Проверьте подписку и её срок.")
			return
		}
	}
	s.changeCartOrFavorites(w, r, func(state *commerce) error {
		state.Cart = mergeCartItems(state.Cart, input.Items, input.KeepExisting)
		return nil
	})
}

func (s *server) deleteCartItem(w http.ResponseWriter, r *http.Request) {
	s.changeCartOrFavorites(w, r, func(state *commerce) error {
		state.Cart = slices.DeleteFunc(state.Cart, func(item cartItem) bool { return item.ID == r.PathValue("id") })
		return nil
	})
}

func (s *server) putFavorite(w http.ResponseWriter, r *http.Request) {
	var input struct {
		Saved *bool `json:"saved"`
	}
	if !readJSON(w, r, &input) {
		return
	}
	id := r.PathValue("id")
	if _, ok := s.products[id]; !ok || input.Saved == nil {
		writeError(w, http.StatusBadRequest, "Проверьте подписку для избранного.")
		return
	}
	s.changeCartOrFavorites(w, r, func(state *commerce) error {
		index := slices.Index(state.Favorites, id)
		if *input.Saved && index < 0 {
			state.Favorites = append(state.Favorites, id)
		} else if !*input.Saved && index >= 0 {
			state.Favorites = slices.Delete(state.Favorites, index, index+1)
		}
		return nil
	})
}

func (s *server) createOrder(w http.ResponseWriter, r *http.Request) {
	var input struct {
		Email string     `json:"email"`
		Cart  []cartItem `json:"cart"`
	}
	if !readJSON(w, r, &input) {
		return
	}
	email := strings.TrimSpace(input.Email)
	if !validEmail(email) {
		writeError(w, http.StatusBadRequest, "Проверьте адрес электронной почты.")
		return
	}
	created := order{ID: rand.Text()[:12], Email: email, Date: time.Now().UTC()}
	summary, _, err := s.updateCommerce(r, func(state *commerce) error {
		if len(state.Cart) == 0 {
			return requestError{http.StatusConflict, "Корзина пуста."}
		}
		if !slices.Equal(state.Cart, input.Cart) {
			return requestError{http.StatusConflict, "Состав корзины изменился. Проверьте заказ и повторите попытку."}
		}
		for _, line := range state.Cart {
			p := s.products[line.ID]
			price := p.Price
			if line.Term == "year" {
				price *= 10
			}
			created.Items = append(created.Items, orderItem{cartItem: line, Name: p.Name, Price: price})
			created.Total += price
		}
		state.Orders = append([]order{created}, state.Orders...)
		state.Cart = []cartItem{}
		return nil
	})
	if err != nil {
		respondError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, struct {
		accountSummary
		OrderID string `json:"orderId"`
	}{summary, created.ID})
}

func (s *server) repeatOrder(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	skipped := 0
	summary, _, err := s.updateCommerce(r, func(state *commerce) error {
		index := slices.IndexFunc(state.Orders, func(entry order) bool { return entry.ID == id })
		if index < 0 {
			return requestError{http.StatusNotFound, "Заказ не найден."}
		}
		var available []cartItem
		for _, item := range state.Orders[index].Items {
			if _, exists := s.products[item.ID]; exists {
				available = append(available, item.cartItem)
			} else {
				skipped++
			}
		}
		if len(available) == 0 {
			return requestError{http.StatusConflict, "Тарифы из этого заказа больше недоступны."}
		}
		state.Cart = mergeCartItems(state.Cart, available, false)
		return nil
	})
	if err != nil {
		respondError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, struct {
		accountSummary
		Skipped int `json:"skipped"`
	}{summary, skipped})
}
