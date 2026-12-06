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

	mux := http.NewServeMux()
	mux.Handle("/", http.FileServer(http.FS(site)))
	mux.HandleFunc("/api/move", handleMove)

	addr := ":8080"
	if value := os.Getenv("ADDR"); value != "" {
		addr = value
	}
	log.Printf("a servir em %s", addr)
	log.Fatal(http.ListenAndServe(addr, mux))
}
