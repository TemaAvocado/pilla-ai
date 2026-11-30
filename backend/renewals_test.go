package backend

import (
	"slices"
	"testing"
	"time"
)

func TestSpendingForecastCountsRenewalsInThirtyDays(t *testing.T) {
	now := time.Date(2026, time.February, 1, 0, 0, 0, 0, time.UTC)
	state := commerce{Renewals: map[string]renewal{}}
	for _, item := range []struct {
		id, bought, term string
		price            int
		automatic        bool
	}{
		{"monthly", "2026-01-01T12:00:00Z", "month", 100, true},
		{"annual", "2025-02-04T12:00:00Z", "year", 1000, true},
		{"outside", "2025-03-03T00:00:01Z", "year", 2000, true},
		{"manual", "2026-01-02T12:00:00Z", "month", 300, false},
	} {
		dated, err := time.Parse(time.RFC3339, item.bought)
		if err != nil {
			t.Fatal(err)
		}
		state.Orders = append(state.Orders, order{ID: item.id, Date: dated, Items: []orderItem{{
			cartItem: cartItem{ID: item.id, Term: item.term}, Name: item.id, Price: item.price,
		}}})
		state.Renewals[item.id+":0"] = renewal{Automatic: item.automatic}
	}
	overview := buildSubscriptionOverview(state, now)
	var names []string
	for _, event := range overview.Forecast.Events {
		names = append(names, event.Name)
	}
	if overview.Forecast.Total != 1200 || !slices.Equal(names, []string{"monthly", "annual", "monthly"}) {
		t.Fatalf("forecast = %d for %v", overview.Forecast.Total, names)
	}
	if !slices.ContainsFunc(overview.Calendar, func(event renewalEvent) bool { return event.Name == "manual" && !event.Automatic }) {
		t.Fatal("calendar is missing the expiration without automatic renewal")
	}
}

func TestCalendarKeepsTheOriginalBillingDay(t *testing.T) {
	bought := time.Date(2026, time.January, 31, 15, 0, 0, 0, time.UTC)
	state := commerce{
		Orders: []order{{ID: "test", Date: bought, Items: []orderItem{{
			cartItem: cartItem{ID: "monthly", Term: "month"}, Name: "monthly", Price: 100,
		}}}},
		Renewals: map[string]renewal{"test:0": {Automatic: true}},
	}
	// The February renewal has already passed. March resumes the original day.
	overview := buildSubscriptionOverview(state, bought.AddDate(0, 0, 29))
	calendar := overview.Calendar
	if len(calendar) < 3 {
		t.Fatalf("calendar has only %d dates", len(calendar))
	}
	for index, date := range []string{"2026-03-31T15:00:00Z", "2026-04-30T15:00:00Z", "2026-05-31T15:00:00Z"} {
		if got := calendar[index].Date.Format(time.RFC3339); got != date {
			t.Errorf("event %d date = %s, want %s", index, got, date)
		}
	}
}
