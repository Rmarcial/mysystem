package engine

import "fmt"

type Position struct {
	board string
}

func ParseFEN(fen string) (Position, error) {
	_ = fen
	
	return Position{}, fmt.Errorf("invalid position")
}
