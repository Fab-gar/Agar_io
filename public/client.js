// client.js
const socket = io();

let playerID = null; 
let gameState = { players: [], food: [], leaderboard: [] };
let mouseX = 0, mouseY = 0;
let WORLD_SIZE = 10000; 

// Variables de Canvas
let canvas, ctx;

document.addEventListener('DOMContentLoaded', () => {
    const startScreen = document.getElementById('start-screen');
    const startButton = document.getElementById('start-button');
    const deathMessage = document.getElementById('death-message');
    
    // Inicializar Canvas (sustituyendo PIXI)
    canvas = document.getElementById('game-canvas');
    ctx = canvas.getContext('2d');
    
    // Ajustar el tamaño del canvas al de la ventana
    const resizeCanvas = () => {
        canvas.width = window.innerWidth;
        canvas.height = window.innerHeight;
    };
    window.addEventListener('resize', resizeCanvas);
    resizeCanvas(); // Llamar al inicio para establecer el tamaño

    // Eventos de la UI
    startButton.addEventListener('click', () => {
        const playerName = document.getElementById('name-input').value.trim() || 'Anónimo';
        socket.emit('playerJoin', playerName);
        startScreen.style.display = 'none';
        deathMessage.style.display = 'none';
    });

    window.addEventListener('mousemove', e => { mouseX = e.clientX; mouseY = e.clientY; });

    window.addEventListener('keydown', e => {
        if (e.key === ' ') socket.emit('playerAction', { type: 'split' });
    });

    // ------------------------------------
    // Actualizaciones del servidor
    // ------------------------------------
    socket.on('welcome', data => {
        playerID = data.playerID;
        gameState = data.gameState;
    });

    socket.on('gameStateUpdate', data => {
        gameState = data;
        updateUI();
        drawGame();
    });
    
    socket.on('playerDied', message => {
        playerID = null;
        deathMessage.textContent = message;
        deathMessage.style.display = 'block';
        setTimeout(() => startScreen.style.display = 'flex', 3000);
    });
});

// Enviar input del mouse al servidor
setInterval(() => {
    if (!playerID || document.getElementById('start-screen').style.display !== 'none') return;
    
    // Buscar la célula más grande para la referencia de la cámara y el input
    const myCells = gameState.players.filter(p => p.baseID === playerID);
    if (myCells.length === 0) return; 

    const playerCell = myCells.reduce((biggest, current) => {
        return (biggest.radius > current.radius) ? biggest : current;
    }, myCells[0]);
    
    // Convertir coordenadas de pantalla (mouse) a coordenadas de mundo
    const worldX = playerCell.x + (mouseX - window.innerWidth / 2);
    const worldY = playerCell.y + (mouseY - window.innerHeight / 2);
    
    socket.emit('playerInput', { mouseX: worldX, mouseY: worldY });
}, 1000/30);


// Función principal para dibujar el juego con Canvas 2D
function drawGame() {
    if (!ctx) return;

    // 1. Limpiar el canvas (fondo)
    ctx.fillStyle = '#111111';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    
    const myCells = gameState.players.filter(p => p.baseID === playerID);
    if (myCells.length === 0) return; 
    
    const playerCell = myCells.reduce((biggest, current) => {
        return (biggest.radius > current.radius) ? biggest : current;
    }, myCells[0]);

    // 2. Lógica de la Cámara (Translation)
    ctx.save();
    
    // Mover el origen de coordenadas para centrar la vista en el jugador
    const camX = canvas.width / 2 - playerCell.x;
    const camY = canvas.height / 2 - playerCell.y;
    ctx.translate(camX, camY);

    // 3. Dibujar Comida
    ctx.fillStyle = '#00ff00';
    for (const f of gameState.food) {
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.radius, 0, Math.PI * 2);
        ctx.fill();
    }

    // 4. Dibujar Jugadores/Bots
    for (const p of gameState.players) {
        // Dibujar la célula
        ctx.beginPath();
        ctx.fillStyle = p.color;
        ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
        ctx.fill();
        
        // Dibujar borde para el jugador principal
        if (p.baseID === playerID) {
            ctx.strokeStyle = '#ffffff';
            ctx.lineWidth = 5;
            ctx.stroke();
        }
        
        // Dibujar nombre
        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'center';
        ctx.font = `${Math.max(10, p.radius / 3)}px Arial`;
        ctx.fillText(p.name, p.x, p.y + p.radius / 4);
    }

    // 5. Restaurar la transformación (para que la UI no se vea afectada)
    ctx.restore();
}

// Actualizar la interfaz de usuario
function updateUI() {
    const list = document.getElementById('leaderboard-list');
    const massDisplay = document.getElementById('current-mass');
    list.innerHTML = '';
    
    gameState.leaderboard.forEach(p => {
        const li = document.createElement('li');
        li.textContent = `${p.name} — Masa: ${p.score}`;
        if (p.id === playerID) li.style.color = 'yellow';
        list.appendChild(li);
    });

    const totalMass = gameState.players
        .filter(p => p.baseID === playerID) // Sumar solo las células del jugador
        .reduce((sum, p) => sum + p.radius, 0);
    massDisplay.textContent = Math.floor(totalMass);
}