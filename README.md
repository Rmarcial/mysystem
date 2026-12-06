# Chess

A minimalist website for playing chess against an engine written in Go.

```
mysystem/
├── main.go      HTTP server: serves web/ (embedded in the binary) and /api/move
├── go.mod
└── web/         frontend (HTML, CSS and JS, no build step)
    ├── index.html
    ├── style.css
    ├── app.js
    ├── vendor/chess.js   chess rules (BSD-2)
    ├── pieces/           cburnett pieces (CC BY-SA 3.0)
    └── fonts/            Familjen Grotesk (OFL)
```

## API contract

```
POST /api/move
Content-Type: application/json

{ "fen": "<current position>", "moves": ["e2e4", "e7e5"], "level": 2 }
```

- `fen`: the position in which the engine has to move.
- `moves`: every move since the starting position, in UCI notation. Used to detect repetitions; can be ignored at first.
- `level`: 1 to 4.

Responses:

```
200 { "move": "g1f3" }                        move in UCI (promotion: "e7e8q")
200 { "move": null, "result": "checkmate" }   the engine has no legal moves
200 { "move": null, "result": "stalemate" }
```

Frontend behaviour:

- **404, 405 or 501**, or server unreachable: falls back to a local engine that plays random moves and shows a notice on screen. This is how it works while `handleMove` returns 501.
- **Any other error** (e.g. 500), invalid JSON, an illegal move, or no response within 60 s: shows the error and a button to request the move again.
- The frontend always validates the received move with chess.js before applying it.

## Running locally

```bash
go run .                 # http://localhost:8080
ADDR=:9000 go run .      # different port
```

The files in `web/` are embedded in the binary, so you need to rebuild after changing the frontend.

## Deploying to the LXC container

```bash
GOOS=linux GOARCH=amd64 CGO_ENABLED=0 go build -o mysystem .
scp mysystem deploy@CONTAINER_IP:/opt/mysystem/mysystem.new
ssh deploy@CONTAINER_IP 'mv /opt/mysystem/mysystem.new /opt/mysystem/mysystem && sudo systemctl restart mysystem'
```