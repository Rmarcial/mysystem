package main

import (
	"embed"
	"encoding/json"
	"io/fs"
	"log"
	"net/http"
	"os"
)

//go:embed web
var webFS embed.FS

func writeJSON(w http.ResponseWriter, v any) {
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(v)
}

func main() {
	site, err := fs.Sub(webFS, "web")
	if err != nil {
		log.Fatal(err)
	}

	router := http.NewServeMux()
	router.Handle("/", http.FileServer(http.FS(site)))
	router.HandleFunc("POST /api/move", handleMove)

	addr := ":9000"
	if value := os.Getenv("ADDR"); value != "" {
		addr = value
	}
	log.Printf("serving at: %s", addr)
	log.Fatal(http.ListenAndServe(addr, router))
}
