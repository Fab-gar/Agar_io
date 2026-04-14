const socket = io();

const gameCanvas = document.getElementById('game-canvas');
const ctx = gameCanvas.getContext('2d');

const minimapCanvas = document.getElementById('minimap');
const minimapCtx = minimapCanvas.getContext('2d');

const joinUI = document.getElementById('join-ui');
const nameInput = document.getElementById('player-name');
const joinButton = document.getElementById('join-button');
const skinSelector = document.getElementById('skin-selector');

// Ocultar el juego al principio
gameCanvas.style.display = 'none';
minimapCanvas.style.display = 'none';
gameCanvas.width = window.innerWidth;
gameCanvas.height = window.innerHeight;

let playerID = null;
let gameState = { players: [], food: [], superFood: [], spikes: [] };
let worldSize = 10000; // Default
let mouseX = 0;
let mouseY = 0;

// --- Variables para la Cámara y el Zoom ---
let camera = { x: 0, y: 0, scale: 1 };
let targetScale = 1; // El zoom al que queremos llegar

const LERP_FACTOR = 0.4; // Factor de suavizado. Un valor más alto = más rápido y responsivo.

const skinImages = {}; // Caché para las imágenes de las skins

// --- Manejo de la Conexión ---
skinSelector.addEventListener('click', (e) => {
    if (e.target.classList.contains('skin-option')) {
        // Quitar 'selected' de la skin anterior
        const currentSelected = skinSelector.querySelector('.selected');
        if (currentSelected) {
            currentSelected.classList.remove('selected');
        }
        // Añadir 'selected' a la nueva skin
        e.target.classList.add('selected');
    }
});

joinButton.addEventListener('click', () => {
    const name = nameInput.value;
    const selectedSkin = skinSelector.querySelector('.skin-option.selected');
    const skin = selectedSkin ? selectedSkin.dataset.skin : 'none';

    socket.emit('playerJoin', { name, skin });
    joinUI.style.display = 'none';
    // Mostrar el canvas del juego
    gameCanvas.style.display = 'block';
    minimapCanvas.style.display = 'block';
});

socket.on('welcome', (data) => {
    playerID = data.playerID;
    worldSize = data.worldSize; // ¡Importante para el minimapa!
    console.log(`Conectado! Tu ID es ${playerID}. El mundo es de ${worldSize}x${worldSize}`);
});

socket.on('gameStateUpdate', (newState) => {
    // Precargar imágenes de skins si no están en caché
    newState.players.forEach(p => {
        if (p.skin && p.skin !== 'none' && !skinImages[p.skin]) {
            const img = new Image(); 
            img.src = p.skin;
            skinImages[p.skin] = img;
        }
    });

    // Lógica de interpolación correcta:
    // Actualizamos el estado, pero mantenemos las posiciones visuales actuales
    // para poder interpolar hacia las nuevas posiciones del servidor.
    newState.players.forEach(newPlayer => {
        const oldPlayer = gameState.players.find(p => p.id === newPlayer.id);
        if (oldPlayer) {
            // Si la célula ya existía, su posición visual actual es la que tenía.
            newPlayer.renderX = oldPlayer.renderX;
            newPlayer.renderY = oldPlayer.renderY;
        }
    });
    gameState = newState;
});

socket.on('death', () => {
    // El jugador ha muerto, mostrar la pantalla para unirse de nuevo.
    joinUI.style.display = 'block';
    // Ocultar el canvas del juego
    gameCanvas.style.display = 'none';
    minimapCanvas.style.display = 'none';
});

// --- Controles del Jugador ---
window.addEventListener('mousemove', (e) => {
    mouseX = e.clientX;
    mouseY = e.clientY;
});

let lastSplitTime = 0; // Tiempo de la última división
const splitCooldown = 500; // Cooldown de 500ms (0.5 segundos)

window.addEventListener('keydown', (e) => {
    if (e.code === 'Space') {
        const now = Date.now();

        // Comprobar si el cooldown ha terminado
        if (now - lastSplitTime < splitCooldown) {
            return; // Ignorar si está en cooldown
        }

        // La división necesita saber hacia dónde apuntar
        const playerMainCell = gameState.players.find(p => p.id === playerID) || gameState.players.filter(p => p.baseID === playerID)[0];
        if (!playerMainCell) return;
        socket.emit('playerAction', {
            type: 'split',
            target: { x: mouseX - gameCanvas.width / 2 + camera.x, y: mouseY - gameCanvas.height / 2 + camera.y } // Enviar solo datos necesarios
        });

        lastSplitTime = now; // Actualizar el tiempo de la última división SÓLO al dividirse.
    } else if (e.code === 'KeyW') {
        // Enviar la posición del mouse para saber la dirección de expulsión
        const playerMainCell = gameState.players.find(p => p.id === playerID);
        if (!playerMainCell) return;
        socket.emit('playerAction', { 
            type: 'ejectMass',
            target: { x: mouseX - gameCanvas.width / 2 + playerMainCell.x, y: mouseY - gameCanvas.height / 2 + playerMainCell.y }
        });
    }
});

// --- Loop de envío de datos al servidor ---
setInterval(() => {
    if (playerID && gameState.players.some(p => p.baseID === playerID)) {
        // Buscamos la célula principal para calcular las coordenadas del mundo
        const playerMainCell = gameState.players.find(p => p.id === playerID) || gameState.players.filter(p => p.baseID === playerID)[0];
        if (playerMainCell) {
            socket.emit('playerInput', {
                mouseX: mouseX - gameCanvas.width / 2 + camera.x,
                mouseY: mouseY - gameCanvas.height / 2 + camera.y
            });
        }
    }
}, 1000 / 30); // Enviar datos 30 veces por segundo

// --- Loop de Renderizado ---
function draw() {
    const playerCells = gameState.players.filter(p => p.baseID === playerID);

    // 1. Limpiar lienzos
    ctx.clearRect(0, 0, gameCanvas.width, gameCanvas.height);
    minimapCtx.clearRect(0, 0, minimapCanvas.width, minimapCanvas.height);

    // Si el jugador no existe (aún no se ha unido o ha muerto), no dibujar nada más
    if (playerCells.length === 0 || !playerID) {
        requestAnimationFrame(draw);
        return;
    }    

    // 1. Limpiar el canvas (fondo) con degradado radial
    const gradient = ctx.createRadialGradient(gameCanvas.width / 2, gameCanvas.height / 2, 0, gameCanvas.width / 2, gameCanvas.height / 2, Math.max(gameCanvas.width, gameCanvas.height) / 2);
    gradient.addColorStop(0, '#1a1a1a'); // Gris más claro cerca del centro
    gradient.addColorStop(1, '#000000'); // Negro en los bordes
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, gameCanvas.width, gameCanvas.height);
    // --- Lógica de la Cámara y Zoom ---
    // Calcular el centro de masa y el radio que engloba todas las células del jugador
    let totalMass = 0;
    let centerX = 0;
    let centerY = 0;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;

    playerCells.forEach(cell => {
        const mass = cell.radius * cell.radius;
        totalMass += mass;
        centerX += cell.x * mass;
        centerY += cell.y * mass;

        // Calcular los límites que contienen a todas las células
        minX = Math.min(minX, cell.x - cell.radius);
        minY = Math.min(minY, cell.y - cell.radius);
        maxX = Math.max(maxX, cell.x + cell.radius);
        maxY = Math.max(maxY, cell.y + cell.radius);
    });

    const cameraTargetX = centerX / totalMass;
    const cameraTargetY = centerY / totalMass;
    
    // El radio de visión se basa en la distancia entre las células más lejanas,
    // no solo en su masa total.
    const viewWidth = maxX - minX;
    const viewHeight = maxY - minY;
    const viewRadius = Math.max(viewWidth, viewHeight) / 2 + 50; // +50 de padding

    // Calcular el zoom objetivo (más grande la célula, más se aleja la cámara)
    // Para que el jugador se vea del mismo tamaño siempre, el zoom debe ser inversamente proporcional a su tamaño.
    targetScale = Math.min(1, Math.max(0.1, Math.pow(30 / viewRadius, 0.4))); // Zoom estilo Agar.io con función de potencia.

    // Suavizar el movimiento de la cámara y el zoom (Lerp)
    camera.x += (cameraTargetX - camera.x) * LERP_FACTOR;
    camera.y += (cameraTargetY - camera.y) * LERP_FACTOR;
    camera.scale += (targetScale - camera.scale) * LERP_FACTOR;

    ctx.save();
    ctx.translate(gameCanvas.width / 2, gameCanvas.height / 2);
    ctx.scale(camera.scale, camera.scale);
    ctx.translate(-camera.x, -camera.y);

    // --- Dibujar Fondo con Cuadrícula ---
    const GRID_SPACING = 100;
    ctx.strokeStyle = '#444'; // Un gris más claro para las líneas
    ctx.lineWidth = 1 / camera.scale; // Hacer las líneas más delgadas a medida que se aleja el zoom

    // Líneas verticales
    for (let x = 0; x <= worldSize; x += GRID_SPACING) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, worldSize);
        ctx.stroke();
    }
    // Líneas horizontales
    for (let y = 0; y <= worldSize; y += GRID_SPACING) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(worldSize, y);
        ctx.stroke();
    }

    // 3. Dibujar la comida
    for (const f of gameState.food) {
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.radius, 0, Math.PI * 2, false);

        // Efecto de resplandor para mayor visibilidad
        ctx.shadowColor = '#32CD32'; // Verde lima brillante
        ctx.shadowBlur = 15;

        const gradient = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, f.radius);
        gradient.addColorStop(0, 'white');
        gradient.addColorStop(0.7, '#32CD32');

        ctx.fillStyle = gradient;
        ctx.fill();
        ctx.shadowBlur = 0; // Resetear el resplandor para otros elementos
    }

    // Dibujar super comida
    if (gameState.superFood) {
        for (const sf of gameState.superFood) {
            ctx.beginPath();
            ctx.arc(sf.x, sf.y, sf.radius, 0, Math.PI * 2);
            const gradient = ctx.createRadialGradient(sf.x, sf.y, 0, sf.x, sf.y, sf.radius);
            gradient.addColorStop(0, '#FFD700'); // Dorado brillante
            gradient.addColorStop(1, '#FFA500'); // Naranja

            ctx.fillStyle = gradient;
            ctx.fill();
        }
    }

    // Dibujar trampas (spikes)
    if (gameState.spikes) {
        for (const s of gameState.spikes) {
            ctx.save();
            ctx.translate(s.x, s.y);

            // 1. Dibujar la base de la mina
            const baseRadius = 70; // Radio base de una mina normal
            const growthFactor = s.radius / baseRadius;
            const bodyColor = growthFactor > 1.1 ? '#444' : '#333'; // Más clara si ha crecido

            ctx.beginPath();
            ctx.arc(0, 0, s.radius, 0, Math.PI * 2);
            ctx.closePath();
            ctx.fillStyle = bodyColor;
            ctx.fill();

            // 2. Dibujar los pinchos encima
            const numSpikes = 12;
            ctx.strokeStyle = '#666'; // Gris más claro para los pinchos
            ctx.lineWidth = 5;
            ctx.beginPath();
            ctx.moveTo(0, -s.radius);
            for (let i = 0; i < numSpikes; i++) {
                ctx.rotate(Math.PI / (numSpikes / 2));
                ctx.moveTo(0, 0);
                ctx.lineTo(0, -s.radius * 1.2); // Pinchos más largos
            }
            ctx.stroke();

            ctx.restore();
        }
    }

    // Dibujar masa expulsada
    if (gameState.ejectedMass) {
        for (const m of gameState.ejectedMass) {
            ctx.beginPath();
            ctx.arc(m.x, m.y, m.radius, 0, Math.PI * 2);
            ctx.fillStyle = m.color; // Usar el color de la célula que lo expulsó
            ctx.fill();
        }
    }

    // 4. Dibujar todos los jugadores (y bots)
    for (const p of gameState.players.sort((a, b) => a.radius - b.radius)) {
        // Si la posición de renderizado no existe, la inicializamos con la del servidor.
        if (p.renderX === undefined) {
            p.renderX = p.x;
            p.renderY = p.y;
        }

        // Interpolar la posición de renderizado hacia la posición real del servidor.
        p.renderX += (p.x - p.renderX) * LERP_FACTOR;
        p.renderY += (p.y - p.renderY) * LERP_FACTOR;

        // --- Efecto de Borde Iluminado ---
        const BORDER_GLOW_SIZE = 150;
        const BORDER_GLOW_COLOR_START = 'rgba(0, 150, 255, 0.4)';
        const BORDER_GLOW_COLOR_END = 'rgba(0, 150, 255, 0)';

        // Borde Izquierdo
        if (p.x - p.radius <= 0) {
            const gradient = ctx.createLinearGradient(0, 0, BORDER_GLOW_SIZE, 0);
            gradient.addColorStop(0, BORDER_GLOW_COLOR_START);
            gradient.addColorStop(1, BORDER_GLOW_COLOR_END);
            ctx.fillStyle = gradient;
            ctx.fillRect(0, p.y - BORDER_GLOW_SIZE * 2, BORDER_GLOW_SIZE, BORDER_GLOW_SIZE * 4);
        }
        // Borde Derecho
        if (p.x + p.radius >= worldSize) {
            const gradient = ctx.createLinearGradient(worldSize - BORDER_GLOW_SIZE, 0, worldSize, 0);
            gradient.addColorStop(0, BORDER_GLOW_COLOR_END);
            gradient.addColorStop(1, BORDER_GLOW_COLOR_START);
            ctx.fillStyle = gradient;
            ctx.fillRect(worldSize - BORDER_GLOW_SIZE, p.y - BORDER_GLOW_SIZE * 2, BORDER_GLOW_SIZE, BORDER_GLOW_SIZE * 4);
        }
        // Borde Superior
        if (p.y - p.radius <= 0) {
            const gradient = ctx.createLinearGradient(0, 0, 0, BORDER_GLOW_SIZE);
            gradient.addColorStop(0, BORDER_GLOW_COLOR_START);
            gradient.addColorStop(1, BORDER_GLOW_COLOR_END);
            ctx.fillStyle = gradient;
            ctx.fillRect(p.x - BORDER_GLOW_SIZE * 2, 0, BORDER_GLOW_SIZE * 4, BORDER_GLOW_SIZE);
        }
        // Borde Inferior
        if (p.y + p.radius >= worldSize) {
            const gradient = ctx.createLinearGradient(0, worldSize - BORDER_GLOW_SIZE, 0, worldSize);
            gradient.addColorStop(0, BORDER_GLOW_COLOR_END);
            gradient.addColorStop(1, BORDER_GLOW_COLOR_START);
            ctx.fillStyle = gradient;
            ctx.fillRect(p.x - BORDER_GLOW_SIZE * 2, worldSize - BORDER_GLOW_SIZE, BORDER_GLOW_SIZE * 4, BORDER_GLOW_SIZE);
        }
        // --- Fin del Efecto de Borde ---


        ctx.beginPath();
        // Usamos las posiciones de renderizado para dibujar
        ctx.arc(p.renderX, p.renderY, p.radius, 0, Math.PI * 2);

        const skinImg = skinImages[p.skin];
        if (p.skin && p.skin !== 'none' && skinImg && skinImg.complete) {
            // Dibujar con Skin
            ctx.save();
            ctx.clip(); // Recorta el área de dibujo a la forma del círculo
            ctx.drawImage(skinImg, p.renderX - p.radius, p.renderY - p.radius, p.radius * 2, p.radius * 2);
            ctx.restore();
        } else {
            // Dibujar con color sólido (fallback)
            ctx.fillStyle = p.color || '#ccc';
            ctx.fill();
        }

        // Dibujar un borde para que la célula sea visible sobre fondos oscuros
        ctx.strokeStyle = p.color;
        ctx.lineWidth = 2;
        ctx.stroke();
        
        // Dibujar nombre
        ctx.fillStyle = 'white';
        ctx.textAlign = 'center';
        ctx.font = `${p.radius * 0.4}px sans-serif`;
        ctx.fillText(p.name, p.renderX, p.renderY);
    }

    // Calcular y mostrar la puntuación del jugador
    let playerScore = 0;
    playerCells.forEach(cell => {
        playerScore += cell.radius;
    });
    document.getElementById('score-display').textContent = `Puntuación: ${Math.floor(playerScore)}`;



    ctx.restore();

    // 5. Dibujar el Leaderboard
    if (gameState.leaderboard) {
        ctx.fillStyle = 'rgba(0, 0, 0, 0.5)';
        ctx.fillRect(gameCanvas.width - 210, 10, 200, 250);
        ctx.fillStyle = 'white';
        ctx.font = '18px sans-serif';
        ctx.fillText('Leaderboard', gameCanvas.width - 110, 40);
        gameState.leaderboard.forEach((entry, index) => {
            ctx.font = '14px sans-serif';
            const text = `${index + 1}. ${entry.name}: ${entry.score}`;
            ctx.fillText(text, gameCanvas.width - 110, 70 + index * 20);
        });
    }

    // 6. ¡Dibujar el Minimapa!
    drawMinimap(playerCells[0]); // Pasamos una célula como referencia

    requestAnimationFrame(draw);
}

function drawMinimap(player) {
    // Fondo y borde del minimapa
    minimapCtx.fillStyle = 'rgba(200, 200, 200, 0.7)';
    minimapCtx.fillRect(0, 0, minimapCanvas.width, minimapCanvas.height);
    minimapCtx.strokeStyle = '#000';
    minimapCtx.strokeRect(0, 0, minimapCanvas.width, minimapCanvas.height);

    const scaleX = minimapCanvas.width / worldSize;
    const scaleY = minimapCanvas.height / worldSize;

    // Dibujar a otros jugadores/bots en el minimapa
    for (const p of gameState.players) {
        if (p.baseID === player.baseID) continue; // No dibujar nuestras propias células de nuevo
        const minimapX = p.x * scaleX;
        const minimapY = p.y * scaleY;
        minimapCtx.fillStyle = 'red'; // Enemigos en rojo
        minimapCtx.fillRect(minimapX - 1, minimapY - 1, 3, 3); // Un pequeño cuadrado
    }

    // Dibujar al jugador actual en el minimapa
    const playerCells = gameState.players.filter(p => p.baseID === player.baseID);
    for (const cell of playerCells) {
        const minimapX = cell.x * scaleX;
        const minimapY = cell.y * scaleY;
        minimapCtx.fillStyle = 'blue'; // Jugador en azul
        minimapCtx.fillRect(minimapX - 1, minimapY - 1, 3, 3);
    }
}


// Iniciar el juego
draw();