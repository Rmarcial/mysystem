package engine

type Position struct {
	board string
}

func ParseFEN(fen string) (Position, error) {
	_ = fen

	return Position{fen}, nil
	//return Position{}, fmt.Errorf("invalid position")
}

func Search(pos Position, level int) (string, bool) {
	return "e7e5", true
}
