// game.js
const express = require('express');
const app = express();
const http = require('http').createServer(app);
const io = require('socket.io')(http);

const PORT = process.env.PORT || 3000;

// Servir archivos estáticos
app.use(express.static(__dirname + '/public'));

http.listen(PORT, () => console.log(`Servidor corriendo en http://localhost:${PORT}`));

// ================================
// Lógica del juego
// ================================
let players = [];
let food = [];
let bots = [];

const WORLD_SIZE = 10000;
const FOOD_COUNT = 100;
const BOT_COUNT = 5;

// Inicializar food
for (let i = 0; i < FOOD_COUNT; i++) {
    food.push({
        id: 'food' + i,
        x: Math.random() * WORLD_SIZE,
        y: Math.random() * WORLD_SIZE,
        radius: 10
    });
}

// Inicializar bots
for (let i = 0; i < BOT_COUNT; i++) {
    bots.push({
        id: 'bot' + i,
        x: Math.random() * WORLD_SIZE,
        y: Math.random() * WORLD_SIZE,
        radius: 30,
        color: '#'+Math.floor(Math.random()*16777215).toString(16),
        name: 'Bot ' + (i+1),
        mass: 30
    });
}

// ================================
// Socket.IO
// ================================
io.on('connection', socket => {
    console.log('Nuevo jugador conectado:', socket.id);

    // Unirse al juego
    socket.on('playerJoin', name => {
        const player = {
            id: socket.id,
            x: WORLD_SIZE/2,
            y: WORLD_SIZE/2,
            radius: 30,
            mass: 30,
            name: name || 'Anónimo',
            color: '#'+Math.floor(Math.random()*16777215).toString(16)
        };
        players.push(player);

        socket.emit('welcome', {
            playerID: socket.id,
            gameState: { players, food, bots }
        });
    });

    // Input del jugador
    socket.on('playerInput', data => {
        const p = players.find(pl => pl.id === socket.id);
        if (p) {
            // Mover hacia la posición del mouse
            const dx = data.mouseX - p.x;
            const dy = data.mouseY - p.y;
            const dist = Math.sqrt(dx*dx + dy*dy);
            const speed = Math.max(5, 50 - p.mass/10);
            if (dist > 1) {
                p.x += dx/dist * speed;
                p.y += dy/dist * speed;
            }

            // Mantener dentro del mundo
            p.x = Math.max(0, Math.min(WORLD_SIZE, p.x));
            p.y = Math.max(0, Math.min(WORLD_SIZE, p.y));
        }
    });

    // Dividir
    socket.on('playerAction', data => {
        if (data.type === 'split') {
            const p = players.find(pl => pl.id === socket.id);
            if (p && p.mass > 20) {
                const newMass = p.mass/2;
                p.mass = newMass;
                p.radius = Math.sqrt(newMass);
                const newPlayer = {
                    id: socket.id+'split'+Date.now(),
                    x: p.x + Math.random()*50-25,
                    y: p.y + Math.random()*50-25,
                    radius: Math.sqrt(newMass),
                    mass: newMass,
                    name: p.name,
                    color: p.color
                };
                players.push(newPlayer);
            }
        }
    });

    // Desconexión
    socket.on('disconnect', () => {
        players = players.filter(p => p.id !== socket.id);
        console.log('Jugador desconectado:', socket.id);
    });
});

// ================================
// Loop de actualización
// ================================
setInterval(() => {
    // Movimiento bots
    for (const b of bots) {
        b.x += Math.random()*20-10;
        b.y += Math.random()*20-10;
        b.x = Math.max(0, Math.min(WORLD_SIZE, b.x));
        b.y = Math.max(0, Math.min(WORLD_SIZE, b.y));
    }

    // Comida
    for (const p of players) {
        for (let i = food.length-1; i >= 0; i--) {
            const f = food[i];
            const dx = p.x - f.x;
            const dy = p.y - f.y;
            const dist = Math.sqrt(dx*dx + dy*dy);
            if (dist < p.radius + f.radius) {
                p.mass += 5;
                p.radius = Math.sqrt(p.mass);
                food.splice(i, 1);
                food.push({
                    id: 'food'+Date.now(),
                    x: Math.random() * WORLD_SIZE,
                    y: Math.random() * WORLD_SIZE,
                    radius: 10
                });
            }
        }
    }

    // Enviar estado a todos los jugadores
    io.emit('gameStateUpdate', { players, food, bots });
}, 1000/30);
