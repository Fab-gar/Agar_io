// server.js
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = 3000;
const WORLD_SIZE = 20000; // Mapa más grande
const FOOD_COUNT_MIN = 2500; // Aumentamos aún más la comida base
const SUPER_FOOD_COUNT = 75; // Comida rara y valiosa
const SUPER_FOOD_RADIUS_GAIN = 2; // Da 4 veces más masa que la comida normal
const BOT_COUNT = 50; // Límite de bots más alto
const EJECT_MASS_COST = 15; // Coste en radio
const EJECT_MASS_RADIUS = 7; // Radio de la masa expulsada
const EJECT_SPEED = 80;
const MERGE_COOLDOWN = 15000; // 15 segundos para poder volver a unirse
const HOTSPOT_COUNT = 8; // Más sectores ricos
const HOTSPOT_RADIUS = 500; // Sectores más pequeños y concentrados
const HOTSPOT_DENSITY_CHANCE = 0.85; // 85% de probabilidad de que la comida aparezca en un hotspot
const SPIKE_COUNT = 25; // Cantidad de trampas con pinchos
const SPIKE_RADIUS = 70; // Radio de las trampas
const SPIKE_MAX_RADIUS = 150; // Radio máximo antes de que una mina se divida al ser alimentada
const SPIKE_SHOT_SPEED = 100; // Velocidad de la mina disparada

// Servir archivos estáticos desde la carpeta 'public'
app.use(express.static(__dirname + '/public'));

// Estado global del juego
let gameState = {
    players: [],
    food: [],
    superFood: [],
    ejectedMass: [],
    foodHotspots: [],
    spikes: [] // Array para las trampas
};

function getRandomColor() {
    return '#' + Math.floor(Math.random() * 16777215).toString(16).padStart(6, '0');
}

// Inicializar comida
function generateNewFoodUnit() {
    let x, y;
    // Decidir si la comida aparece en un hotspot o en cualquier lugar
    if (gameState.foodHotspots.length > 0 && Math.random() < HOTSPOT_DENSITY_CHANCE) {
        // Elegir un hotspot al azar
        const hotspot = gameState.foodHotspots[Math.floor(Math.random() * gameState.foodHotspots.length)];
        // Generar coordenadas dentro del radio del hotspot
        const angle = Math.random() * 2 * Math.PI;
        const radius = Math.random() * HOTSPOT_RADIUS;
        x = hotspot.x + Math.cos(angle) * radius;
        y = hotspot.y + Math.sin(angle) * radius;
    } else {
        // Generar en cualquier lugar del mapa
        x = Math.random() * WORLD_SIZE;
        y = Math.random() * WORLD_SIZE;
    }

    return {
        id: 'food' + Math.random().toString(36).substr(2, 9),
        x: Math.max(0, Math.min(WORLD_SIZE, x)),
        y: Math.max(0, Math.min(WORLD_SIZE, y)),
        radius: 5
    };
}

function generateNewSuperFoodUnit() {
    return {
        id: 'sfood' + Math.random().toString(36).substr(2, 9),
        x: Math.random() * WORLD_SIZE,
        y: Math.random() * WORLD_SIZE,
        radius: 8 // Ligeramente más grande para que se note
    };
}


// Generar posiciones para los hotspots de comida
function updateFoodHotspots() {
    console.log("¡Actualizando sectores de comida!");
    gameState.foodHotspots = [];
    for (let i = 0; i < HOTSPOT_COUNT; i++) {
        gameState.foodHotspots.push({
            x: Math.random() * WORLD_SIZE,
            y: Math.random() * WORLD_SIZE
        });
    }
}

// Generar trampas con pinchos
function spawnSpikes() {
    for (let i = 0; i < SPIKE_COUNT; i++) {
        gameState.spikes.push({
            id: 'spike' + i,
            x: Math.random() * WORLD_SIZE,
            y: Math.random() * WORLD_SIZE,
            radius: SPIKE_RADIUS,
            vx: 0, // Velocidad X para minas disparadas
            vy: 0, // Velocidad Y para minas disparadas
            isMoving: false
        });
    }
    console.log(`${SPIKE_COUNT} trampas con pinchos generadas.`);
}

// Inicializar bots
function spawnBots() {
    // Crear solo un bot inicial para no empezar en un mundo vacío
    if (BOT_COUNT > 0) {
        const botId = 'bot_initial_0';
        gameState.players.push({
            id: botId, name: 'Bot 1',
            x: Math.random() * WORLD_SIZE, y: Math.random() * WORLD_SIZE,
            radius: 30, mass: 900, color: getRandomColor(),
            isBot: true, canSplit: true, baseID: botId,
            mergeCooldownUntil: 0
        });
        console.log('Bot inicial creado.');
    }

}

// Llenar el mapa de comida inicialmente
for (let i = 0; i < FOOD_COUNT_MIN; i++) {
    gameState.food.push(generateNewFoodUnit());
}
// Llenar el mapa con super comida
for (let i = 0; i < SUPER_FOOD_COUNT; i++) {
    gameState.superFood.push(generateNewSuperFoodUnit());
}

updateFoodHotspots();
spawnBots();
spawnSpikes();

function getLeaderboard() {
    const leaderData = {};
    for (const p of gameState.players) {
        const key = p.baseID || p.id;
        if (!leaderData[key]) {
            leaderData[key] = { id: key, name: p.name, score: Math.floor(p.radius) };
        } else {
            leaderData[key].score += Math.floor(p.radius);
        }
    }
    
    return Object.values(leaderData)
        .sort((a, b) => b.score - a.score)
        .slice(0, 10);
}

function dist(p1, p2) {
    return Math.hypot(p1.x - p2.x, p1.y - p2.y);
}

function updateCell(cell, targetX, targetY) {
    const dx = targetX - cell.x;
    const dy = targetY - cell.y;
    const distance = Math.sqrt(dx * dx + dy * dy);
    const speed = Math.max(3.5, 450 / cell.radius);


    // Si la distancia es muy pequeña, no moverse para evitar temblores.
    if (distance > 1) {
        cell.x += (dx / distance) * speed;
        cell.y += (dy / distance) * speed;
    }

    cell.x = Math.max(cell.radius, Math.min(WORLD_SIZE - cell.radius, cell.x));
    cell.y = Math.max(cell.radius, Math.min(WORLD_SIZE - cell.radius, cell.y));

    // Aplicar velocidad si la célula la tiene (por ejemplo, después de una división)
    if (cell.vx || cell.vy) {
        cell.x += cell.vx;
        cell.y += cell.vy;

        // Aplicar fricción para que la velocidad disminuya
        cell.vx *= 0.85;
        cell.vy *= 0.85;

        // Detener el movimiento si la velocidad es muy baja
        if (Math.hypot(cell.vx, cell.vy) < 0.1) {
            cell.vx = cell.vy = 0;
        }
    }

    // 1. Comer comida
    gameState.food = gameState.food.filter(f => {
        if (dist(f, cell) < cell.radius + f.radius) {
            cell.radius += 0.5;
            return false;
        }
        return true;
    });

    // Comer super comida
    gameState.superFood = gameState.superFood.filter(sf => {
        if (dist(sf, cell) < cell.radius + sf.radius) {
            cell.radius += SUPER_FOOD_RADIUS_GAIN; // Ganancia mayor
            return false;
        }
        return true;
    });


    // Comer masa expulsada
    gameState.ejectedMass = gameState.ejectedMass.filter(m => {
        // Evitar comer la masa recién expulsada por uno mismo
        if (m.ejectedBy === cell.baseID && Date.now() - m.timestamp < 200) {
            return true;
        }
        if (dist(m, cell) < cell.radius) {
            cell.radius += 1; // Ganancia menor que la comida normal
            return false;
        }
        return true;
    });

    // 3. Colisión con Trampas (Spikes)
    let spikeToRemove = null;
    for (const spike of gameState.spikes) {
        // Solo las células más grandes que la trampa pueden activarla
        if (dist(spike, cell) < cell.radius && cell.radius > spike.radius * 1.1) {
            spikeToRemove = spike.id; // Marcar para eliminar

            // Lógica de "explosión": dividir la célula en ~10 trozos
            const numPieces = 10;
            const originalRadius = cell.radius;
            const pieceRadius = originalRadius / Math.sqrt(numPieces); // Conservar masa total

            // Reducir la célula original
            cell.radius = pieceRadius;

            // La mina disparada también se consume
            if (spike.isMoving) {
                spikeToRemove = spike.id;
            }
            // Crear las nuevas piezas
            for (let i = 0; i < numPieces - 1; i++) {
                const angle = Math.random() * 2 * Math.PI;
                const newCell = {
                    id: cell.baseID + '_split_' + Date.now() + i,
                    name: cell.name,
                    x: cell.x + Math.cos(angle) * originalRadius, // Lanzar las piezas
                    y: cell.y + Math.sin(angle) * originalRadius,
                    radius: pieceRadius,
                    color: cell.color,
                    skin: cell.skin,
                    isBot: cell.isBot,
                    baseID: cell.baseID,
                    mergeCooldownUntil: Date.now() + MERGE_COOLDOWN + 5000 // Cooldown más largo
                };
                gameState.players.push(newCell);
            }
            break; // Salir del bucle de spikes, una célula solo puede chocar con uno por tick
        }
    }

    if (spikeToRemove) {
        gameState.spikes = gameState.spikes.filter(s => s.id !== spikeToRemove);
    }

}

function updateBots() {
    const botBaseIDs = [...new Set(gameState.players.filter(p => p.isBot).map(p => p.baseID))];

    for (const baseID of botBaseIDs) {
        const botCells = gameState.players.filter(p => p.baseID === baseID);
        if (botCells.length === 0) continue;

        // La célula más grande del bot toma las decisiones
        // Usar la célula más grande como referencia para la toma de decisiones
        const mainBotCell = botCells.reduce((a, b) => a.radius > b.radius ? a : b);

        let target = null;
        let isFleeing = false;

        // 1. Huir de jugadores más grandes (máxima prioridad)
        for (const p of gameState.players) {
            if (p.baseID === baseID) continue; // No huir de sí mismo
            const d = dist(mainBotCell, p);
            if (p.radius > mainBotCell.radius * 1.1 && d < p.radius * 2.5) {
                target = { x: mainBotCell.x + (mainBotCell.x - p.x), y: mainBotCell.y + (mainBotCell.y - p.y) };
                isFleeing = true;
                break;
            }
        }

        // 2. Evitar trampas si el bot es más grande que ellas
        if (!isFleeing && mainBotCell.radius > SPIKE_RADIUS * 1.1) {
            for (const spike of gameState.spikes) {
                const d = dist(mainBotCell, spike);
                if (d < spike.radius + mainBotCell.radius * 2) { // Un área de detección generosa
                    target = { x: mainBotCell.x + (mainBotCell.x - spike.x), y: mainBotCell.y + (mainBotCell.y - spike.y) };
                    isFleeing = true;
                    break;
                }
            }
        }

        // Nuevo: Lógica para atacar al jugador humano
        const humanPlayerCells = gameState.players.filter(p => !p.isBot && p.baseID); // Asume que el jugador humano tiene un baseID
        if (!isFleeing && humanPlayerCells.length > 0) {
            const humanPlayerMainCell = humanPlayerCells.reduce((a, b) => a.radius > b.radius ? a : b);
            const d = dist(mainBotCell, humanPlayerMainCell);

            // Si el bot es significativamente más grande que el jugador humano
            if (mainBotCell.radius > humanPlayerMainCell.radius * 1.2 && d < mainBotCell.radius * 5) { // Dentro de un rango de caza razonable
                target = humanPlayerMainCell;

                // Estrategia de "Ofrecer Comida" (Cebo) o ataque con masa expulsada
                // Si el bot es grande, tiene cooldown y hay una probabilidad
                if (mainBotCell.radius > 60 && Date.now() > (mainBotCell.botEjectCooldown || 0) && Math.random() < 0.2) { // 20% de probabilidad de expulsar masa
                    const dx = humanPlayerMainCell.x - mainBotCell.x;
                    const dy = humanPlayerMainCell.y - mainBotCell.y;
                    const angle = Math.atan2(dy, dx);

                    // Cada célula del bot expulsa masa hacia el jugador
                    for (const cell of botCells) {
                        if (cell.radius >= 35) { // Necesita un radio mínimo para expulsar
                            cell.radius -= 1; // Coste de expulsar
                            const ejected = {
                                id: 'eject_' + Date.now() + Math.random(),
                                x: cell.x + Math.cos(angle) * (cell.radius + 5),
                                y: cell.y + Math.sin(angle) * (cell.radius + 5),
                                vx: Math.cos(angle) * EJECT_SPEED,
                                vy: Math.sin(angle) * EJECT_SPEED,
                                radius: EJECT_MASS_RADIUS,
                                color: cell.color,
                                ejectedBy: cell.baseID,
                                timestamp: Date.now()
                            };
                            gameState.ejectedMass.push(ejected);
                        }
                    }
                    mainBotCell.botEjectCooldown = Date.now() + 3000; // Cooldown de 3 segundos para la expulsión de masa del bot
                }
            }
        }

        // 3. Cazar jugadores más pequeños si no está huyendo
        if (!isFleeing) {
            for (const p of gameState.players) {
                if (p.baseID === baseID) continue;
                const d = dist(mainBotCell, p);
                if (mainBotCell.radius > p.radius * 1.1 && d < mainBotCell.radius * 3) {
                    target = p;
                    break;
                }
            }
        }

        // 4. Buscar comida si no hay nada mejor que hacer
        if (!target) {
            let closestFood = null;
            let minFoodDist = Infinity;
            for (const f of gameState.food) {
                const d = dist(mainBotCell, f);
                if (d < minFoodDist) {
                    minFoodDist = d;
                    closestFood = f;
                }
            }
            if (closestFood) {
                target = closestFood;
            } else {
                // Si no hay comida, moverse hacia el centro de sus propias células para reagruparse
                const centerX = botCells.reduce((sum, cell) => sum + cell.x, 0) / botCells.length;
                const centerY = botCells.reduce((sum, cell) => sum + cell.y, 0) / botCells.length;
                target = { x: centerX, y: centerY };
            }
        }

        // 5. Mover todas las células del bot hacia el objetivo
        for (const cell of botCells) {
            if (target) {
                updateCell(cell, target.x, target.y);
            } else {
                // Movimiento aleatorio si no hay objetivo
                updateCell(cell, cell.x + Math.random() * 50 - 25, cell.y + Math.random() * 50 - 25);
            }
        }

        // 6. Lógica de división para cazar
        if (!isFleeing && mainBotCell.canSplit && target && target.id && mainBotCell.radius > 60 && mainBotCell.radius > target.radius * 1.5) {
            const d = dist(mainBotCell, target);
            // Condición para dividirse: el objetivo está al alcance y el bot no tiene demasiadas células
            if (d < mainBotCell.radius * 4 && botCells.length < 16) {
                // Dirección hacia el objetivo
                const dx = target.x - mainBotCell.x;
                const dy = target.y - mainBotCell.y;
                const angle = Math.atan2(dy, dx);

                // La célula original también entra en cooldown
                mainBotCell.mergeCooldownUntil = Date.now() + MERGE_COOLDOWN;

                const newRadius = mainBotCell.radius / Math.SQRT2;

                const newCell = {
                    id: mainBotCell.id + '_split_' + Date.now() + Math.random(),
                    name: mainBotCell.name,
                    x: mainBotCell.x, // Empieza en la misma posición
                    y: mainBotCell.y,
                    // ¡Aquí está la mejora para el bot!
                    vx: Math.cos(angle) * 150, // Impulso fuerte hacia el objetivo
                    vy: Math.sin(angle) * 150,
                    radius: newRadius,
                    mass: newRadius ** 2,
                    color: mainBotCell.color,
                    skin: mainBotCell.skin,
                    isBot: true,
                    baseID: mainBotCell.baseID,
                    mergeCooldownUntil: Date.now() + MERGE_COOLDOWN // Cooldown para la nueva célula
                };

                mainBotCell.radius = newRadius; // Reducir la célula original
                mainBotCell.mass = newRadius ** 2;
                gameState.players.push(newCell);
            }
        }
    }
}

function handleEating() {
    const playersCopy = [...gameState.players];
    const eatenCells = new Set();
    const EAT_FACTOR = 1.1;

    for (let i = 0; i < playersCopy.length; i++) {
        for (let j = i + 1; j < playersCopy.length; j++) {
            const p1 = playersCopy[i];
            const p2 = playersCopy[j];

            // Un jugador no puede comerse a sí mismo. La fusión se maneja en handleMerging.
            if (p1.baseID === p2.baseID) continue;

            // Si la célula está inactiva, evitar la lógica de comer al pasar
            const isP1MovingFast = p1.vx || p1.vy;
            const isP2MovingFast = p2.vx || p2.vy;

            if (eatenCells.has(p1.id) || eatenCells.has(p2.id)) continue;

            const d = dist(p1, p2);

            // p1 come a p2
            if (d < p1.radius && p1.radius > p2.radius * EAT_FACTOR) {
                p1.radius = Math.sqrt(p1.radius ** 2 + p2.radius ** 2); // Conservar masa
                // Si p1 se mueve rápido, comerse a p2 sin importar la distancia
                if (isP1MovingFast) {
                    p1.radius = Math.sqrt(p1.radius ** 2 + p2.radius ** 2); // Conservar masa
                }
                eatenCells.add(p2.id);
            } 
            // p2 come a p1
            else if (d < p2.radius && p2.radius > p1.radius * EAT_FACTOR) {
                p2.radius = Math.sqrt(p2.radius ** 2 + p1.radius ** 2); // Conservar masa
                // Si p2 se mueve rápido, comerse a p1 sin importar la distancia
                if (isP2MovingFast) {
                    p2.radius = Math.sqrt(p2.radius ** 2 + p1.radius ** 2); // Conservar masa
                }
                eatenCells.add(p1.id);
            }
        }
    }

    // Primero, obtener una lista de los jugadores humanos cuyas células fueron comidas
    const potentiallyDeadPlayers = new Set();
    eatenCells.forEach(eatenId => {
        const eatenCell = playersCopy.find(p => p.id === eatenId);
        if (eatenCell && !eatenCell.isBot) {
            potentiallyDeadPlayers.add(eatenCell.baseID);
        }
    });

    gameState.players = gameState.players.filter(p => !eatenCells.has(p.id));

    // Ahora, con el estado actualizado, comprobar si alguno de esos jugadores ya no tiene células
    potentiallyDeadPlayers.forEach(playerID => {
        if (gameState.players.every(p => p.baseID !== playerID)) {
            io.to(playerID).emit('death');
        }
    });
}

function handleMerging() {
    const playerBaseIDs = [...new Set(gameState.players.map(p => p.baseID))];

    for (const baseID of playerBaseIDs) {
        if (!baseID) continue; // Ignorar si no tiene baseID (comida, etc.)

        let playerCells = gameState.players.filter(p => p.baseID === baseID);
        if (playerCells.length <= 1) continue;

        // Lógica de fusión más segura y eficiente
        let mergedInThisPass;
        let continueMerging = true;
        while (continueMerging) {
            continueMerging = false;
            if (playerCells.length <= 1) break;

            for (let i = 0; i < playerCells.length; i++) {
                for (let j = i + 1; j < playerCells.length; j++) {
                    const cell1 = playerCells[i];
                    const cell2 = playerCells[j];

                    const d = dist(cell1, cell2);
                    const canMerge = Date.now() > (cell1.mergeCooldownUntil || 0) && Date.now() > (cell2.mergeCooldownUntil || 0);

                    if (d < (cell1.radius + cell2.radius) / 2 && canMerge) {
                        const biggerCell = cell1.radius > cell2.radius ? cell1 : cell2;
                        const smallerCell = cell1.radius > cell2.radius ? cell2 : cell1;

                        biggerCell.radius = Math.sqrt(biggerCell.radius ** 2 + smallerCell.radius ** 2);
                        gameState.players = gameState.players.filter(p => p.id !== smallerCell.id);
                        playerCells = gameState.players.filter(p => p.baseID === baseID);
                        continueMerging = true; // Hubo una fusión, reiniciar el proceso
                        break; // Salir del bucle j
                    }
                }
                if (continueMerging) break; // Salir del bucle i
            }
        }
    }
}

// Conexión de jugadores
io.on('connection', socket => {
    console.log('Nuevo jugador conectado:', socket.id);

    // Manejar la solicitud de unión del jugador
    socket.on('playerJoin', ({ name, skin }) => {
        // Evitar que un jugador se una dos veces
        if (gameState.players.some(p => p.baseID === socket.id)) {
            console.log(`Jugador ${socket.id} ya existe.`);
            return;
        }

        const nameClean = name ? name.trim().substring(0, 15) : 'Anónimo';
        
        // Crear célula principal del jugador
        const player = {
            id: socket.id, // ID principal de la célula
            name: nameClean,
            x: Math.random() * WORLD_SIZE,
            y: Math.random() * WORLD_SIZE,
            radius: 30,
            mass: 900, 
            color: getRandomColor(),
            canSplit: true,
            isBot: false,
            baseID: socket.id, // ID base para agrupar células
            skin: skin || 'none',
            vx: 0, // Velocidad inicial en X
            vy: 0, // Velocidad inicial en Y
            mergeCooldownUntil: 0
        };
        
        // ¡CRÍTICO! Añadir el jugador al estado global
        gameState.players.push(player);
        
        console.log(`Jugador unido: ${player.name} (${socket.id})`);

        // Enviar evento de bienvenida y estado inicial
        socket.emit('welcome', { playerID: socket.id, gameState, worldSize: WORLD_SIZE });
        
        // Opcional: Enviar un estado inicial a todos para notificar la nueva conexión
        io.emit('gameStateUpdate', {
            players: gameState.players,
            food: gameState.food.slice(0, 1000),
            leaderboard: getLeaderboard()
        });
    });

    socket.on('playerInput', data => {
        const playerCells = gameState.players.filter(p => p.baseID === socket.id);
        for (const cell of playerCells) {
            updateCell(cell, data.mouseX, data.mouseY);
        }
    });

    socket.on('playerAction', data => {
        if (data.type === 'split') {
            // Usamos una copia para no modificar el array mientras lo iteramos
            const playerCellsToSplit = [...gameState.players.filter(p => p.baseID === socket.id && p.radius >= 40)];
            
            for (const cell of playerCellsToSplit) {
                // No permitir dividir si ya tienes el máximo de células (ej. 16)
                if (gameState.players.filter(p => p.baseID === socket.id).length >= 16) break;

                // Aplicar cooldown de fusión a la célula original
                cell.mergeCooldownUntil = Date.now() + MERGE_COOLDOWN;

                // Dirección de división hacia el cursor
                const dx = data.target.x - cell.x;
                const dy = data.target.y - cell.y;
                const angle = Math.atan2(dy, dx);

                // Conservar la masa: la nueva área es la mitad, el nuevo radio es radio / sqrt(2)
                const newRadius = cell.radius / Math.SQRT2;

                const newCell = {
                    id: socket.id + '_split_' + Date.now() + Math.random(),
                    name: cell.name,
                    x: cell.x, // La nueva célula empieza en la misma posición
                    y: cell.y,
                    // ¡Aquí está la mejora! Añadimos velocidad inicial
                    vx: Math.cos(angle) * 150, // Impulso fuerte hacia el cursor
                    vy: Math.sin(angle) * 150,

                    radius: newRadius,
                    mass: newRadius ** 2,
                    color: cell.color,
                    canSplit: false,
                    isBot: false,
                    baseID: socket.id,
                    skin: cell.skin,
                    mergeCooldownUntil: Date.now() + MERGE_COOLDOWN
                }
                
                cell.radius = newRadius; // Reducir la célula original
                cell.mass = newRadius ** 2;

                gameState.players.push(newCell);
            }
        } else if (data.type === 'ejectMass') {
            const playerCells = gameState.players.filter(p => p.baseID === socket.id);
            for (const cell of playerCells) {
                if (cell.radius < 35) continue; // Necesita un radio mínimo para expulsar

                cell.radius -= 1; // Coste de expulsar

                const dx = data.target.x - cell.x;
                const dy = data.target.y - cell.y;
                const angle = Math.atan2(dy, dx);

                const ejected = {
                    id: 'eject_' + Date.now() + Math.random(),
                    x: cell.x + Math.cos(angle) * (cell.radius + 5),
                    y: cell.y + Math.sin(angle) * (cell.radius + 5),
                    vx: Math.cos(angle) * EJECT_SPEED,
                    vy: Math.sin(angle) * EJECT_SPEED,
                    radius: EJECT_MASS_RADIUS,
                    color: cell.color,
                    ejectedBy: cell.baseID,
                    timestamp: Date.now()
                };

                gameState.ejectedMass.push(ejected);
            }
        }
    });

    socket.on('disconnect', () => {
        const playerInfo = gameState.players.find(p => p.baseID === socket.id);
        // Eliminar todas las células asociadas al jugador desconectado
        gameState.players = gameState.players.filter(p => p.baseID !== socket.id);
        if (playerInfo) {
            console.log(`Jugador ${playerInfo.name} (${socket.id}) desconectado.`);
        } else {
            console.log('Jugador desconectado:', socket.id);
        }
    });
});

// Ciclo principal del juego
setInterval(() => {
    updateBots();
    handleMerging();
    handleEating();

    // Actualizar posición de la masa expulsada y aplicar fricción
    for (const m of gameState.ejectedMass) {
        m.x += m.vx / 5; // Se mueve
        m.y += m.vy / 5;
        m.vx *= 0.95; // Pierde velocidad (fricción)
        m.vy *= 0.95;
        m.x = Math.max(0, Math.min(WORLD_SIZE, m.x));
        m.y = Math.max(0, Math.min(WORLD_SIZE, m.y));
    }

    // Colisión de masa expulsada con minas
    gameState.ejectedMass = gameState.ejectedMass.filter(mass => {
        for (const spike of gameState.spikes) {
            if (dist(mass, spike) < spike.radius) {
                spike.radius = Math.sqrt(spike.radius ** 2 + mass.radius ** 2); // Crecer la mina

                // Si la mina alcanza el tamaño máximo, se divide y dispara
                if (spike.radius > SPIKE_MAX_RADIUS) {
                    spike.radius = SPIKE_RADIUS; // La mina original vuelve a su tamaño

                    const angle = Math.atan2(mass.vy, mass.vx); // Disparar en la dirección de la masa
                    const newSpike = {
                        id: 'spike_' + Date.now(),
                        x: spike.x,
                        y: spike.y,
                        radius: SPIKE_RADIUS,
                        vx: Math.cos(angle) * SPIKE_SHOT_SPEED,
                        vy: Math.sin(angle) * SPIKE_SHOT_SPEED,
                        isMoving: true
                    };
                    gameState.spikes.push(newSpike);
                }
                return false; // La masa es consumida por la mina
            }
        }
        return true; // La masa no chocó con ninguna mina
    });

    // Mover las minas disparadas
    for (const spike of gameState.spikes) {
        if (spike.isMoving) {
            spike.x += spike.vx / 5;
            spike.y += spike.vy / 5;
            spike.vx *= 0.98; // Las minas disparadas también pierden velocidad
            spike.vy *= 0.98;

            // Detener la mina si va muy lenta o toca un borde
            if (Math.hypot(spike.vx, spike.vy) < 1 || spike.x <= 0 || spike.x >= WORLD_SIZE || spike.y <= 0 || spike.y >= WORLD_SIZE) {
                spike.isMoving = false;
                spike.vx = 0;
                spike.vy = 0;
            }
        }
    }

    while (gameState.food.length < FOOD_COUNT_MIN) {
        gameState.food.push(generateNewFoodUnit());
    }

    // Regenerar trampas si es necesario
    if (gameState.spikes.length < SPIKE_COUNT) {
        gameState.spikes.push({ id: 'spike' + Date.now(), x: Math.random() * WORLD_SIZE, y: Math.random() * WORLD_SIZE, radius: SPIKE_RADIUS });
    }

    io.emit('gameStateUpdate', {
        players: gameState.players,
        food: gameState.food.slice(0, 1000),
        superFood: gameState.superFood,
        ejectedMass: gameState.ejectedMass,
        spikes: gameState.spikes,
        leaderboard: getLeaderboard()
    });
}, 1000 / 30); // 30 FPS

server.listen(PORT, () => console.log(`Servidor corriendo en http://localhost:${PORT}`));

// Intervalo para cambiar la ubicación de los hotspots de comida
setInterval(updateFoodHotspots, 30000); // Rotan cada 30 segundos

// Intervalo para que nuevos bots se unan al juego
setInterval(() => {
    const currentBotCount = gameState.players.filter(p => p.isBot).length;

    if (currentBotCount < BOT_COUNT) {
        const botId = 'bot_' + Date.now();
        const newBot = {
            id: botId,
            name: 'Bot ' + (currentBotCount + 1),
            x: Math.random() * WORLD_SIZE,
            y: Math.random() * WORLD_SIZE,
            radius: 30,
            mass: 900,
            color: getRandomColor(),
            isBot: true, // Es un bot
            botEjectCooldown: 0, // Añadir cooldown para expulsar masa
            canSplit: true,
            baseID: botId,
            mergeCooldownUntil: 0
        };
        gameState.players.push(newBot);
        console.log('Un nuevo bot se ha unido a la partida. Total de bots:', currentBotCount + 1);
    }
}, 10000); // Un nuevo bot intenta unirse cada 10 segundos