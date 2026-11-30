// Package frontend embeds the files served by the website.
package frontend

import "embed"

// Files contains the public pages and assets.
//
//go:embed *.html assets robots.txt sitemap.xml
var Files embed.FS
