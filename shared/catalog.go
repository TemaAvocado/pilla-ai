// Package shared contains the product catalog used by the server and storefront.
package shared

import (
	"embed"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
)

// Catalog contains the JavaScript declaration loaded by the storefront.
//
//go:embed products.js
var Catalog embed.FS

type Product struct {
	ID    string `json:"id"`
	Name  string `json:"name"`
	Price int    `json:"price"`
}

func LoadProducts() (map[string]Product, error) {
	script, err := Catalog.ReadFile("products.js")
	if err != nil {
		return nil, err
	}
	// The declaration is a JSON array with a JavaScript assignment.
	source, found := strings.CutPrefix(string(script), "const products = ")
	if !found {
		return nil, errors.New("products.js: products declaration missing")
	}
	var entries []Product
	if err := json.NewDecoder(strings.NewReader(source)).Decode(&entries); err != nil {
		return nil, fmt.Errorf("products.js: %w", err)
	}
	products := make(map[string]Product, len(entries))
	for _, product := range entries {
		if _, exists := products[product.ID]; exists || product.ID == "" || product.Name == "" || product.Price <= 0 {
			return nil, fmt.Errorf("products.js: invalid product %q", product.ID)
		}
		products[product.ID] = product
	}
	return products, nil
}
