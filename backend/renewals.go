package backend

import (
	"sort"
	"time"
)

type renewalEvent struct {
	Date      time.Time `json:"date"`
	Name      string    `json:"name"`
	Term      string    `json:"term"`
	Automatic bool      `json:"automatic"`
	Price     int       `json:"price"`
}

type spendingForecast struct {
	Total  int            `json:"total"`
	Events []renewalEvent `json:"events"`
}

type subscriptionOverview struct {
	Subscriptions []subscription   `json:"subscriptions"`
	Calendar      []renewalEvent   `json:"calendar"`
	Forecast      spendingForecast `json:"forecast"`
}

func buildSubscriptionOverview(state commerce, now time.Time) subscriptionOverview {
	overview := subscriptionOverview{
		Subscriptions: activeSubscriptions(state, now),
		Calendar:      []renewalEvent{},
		Forecast:      spendingForecast{Events: []renewalEvent{}},
	}
	// Include the current month and the next 12 in any browser time zone.
	calendarEnd := time.Date(now.Year(), now.Month()+14, 1, 0, 0, 0, 0, time.UTC)
	forecastEnd := now.Add(30 * 24 * time.Hour)
	for _, row := range overview.Subscriptions {
		for date := row.End; date.Before(calendarEnd); date = addBillingMonths(date, billingMonths(row.Item.Term), row.anchorDay) {
			overview.Calendar = append(overview.Calendar, renewalEvent{
				Date: date, Name: row.Item.Name, Term: row.Item.Term, Automatic: row.Automatic, Price: row.Item.Price,
			})
			if !row.Automatic {
				break
			}
		}
	}
	sort.SliceStable(overview.Calendar, func(i, j int) bool {
		return overview.Calendar[i].Date.Before(overview.Calendar[j].Date)
	})
	for _, event := range overview.Calendar {
		if event.Date.After(forecastEnd) {
			break
		}
		if event.Automatic {
			overview.Forecast.Events = append(overview.Forecast.Events, event)
			overview.Forecast.Total += event.Price
		}
	}
	return overview
}
