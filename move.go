package main

import (
	"encoding/json"
	"mysystem/engine"
	"net/http"
)

// MAX_MOVE_BODY_BYTES limits the size of a /api/move request body.
// A FEN plus a full game's move list is only a few KB; 64 KiB is plenty.
const MAX_MOVE_BODY_BYTES = 64 << 10 // 64 KiB

// Pedido que o frontend envia para /api/move.
type moveRequest struct {
	FEN   string   `json:"fen"`   // initial position
	Moves []string `json:"moves"` // moves since initial position, in UCI
	Level int      `json:"level"` // 1 to 4
}

// Resposta esperada pelo frontend.
type moveResponse struct {
	Move   *string `json:"move"`             // ex.: "e7e5"; nil se não houver lances
	Result string  `json:"result,omitempty"` // "checkmate" ou "stalemate"
}

func handleMove(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "use POST", http.StatusMethodNotAllowed)
		return
	}

	var req moveRequest
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, MAX_MOVE_BODY_BYTES)).Decode(&req); err != nil {
		http.Error(w, "invalid JSON", http.StatusBadRequest)
		return
	}

	// chess engine
	_, err := engine.ParseFEN(req.FEN)
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}

	//   best, ok := engine.Search(pos, req.Level)
	//   if !ok { writeJSON(w, moveResponse{Result: "checkmate"}) ; return }
	//   writeJSON(w, moveResponse{Move: &best})
	//
	// Enquanto devolver 501, o frontend usa a engine aleatória local.

	_ = req
	http.Error(w, "engine ainda não implementada", http.StatusNotImplemented)
}
