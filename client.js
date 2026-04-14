document.addEventListener('DOMContentLoaded', () => {
    const socket = io();
    let mousePos = { x: 0, y: 0 };

    const startScreen = document.getElementById('start-screen');
    const playerNameInput = document.getElementById('playerNameInput');
    const playButton = document.getElementById('playButton');
    const skinOptions = document.querySelectorAll('.skin-option');

    const canvas = document.getElementById('gameCanvas');
    const ctx = canvas.getContext('2d');
    const skinImages = {}; // Caché para las imágenes de los skins ya cargadas

    let selectedSkin = 'none'; // Skin por defecto
    let playerID = null;
    let gameState = {};
    let worldSize = { width: 2000, height: 2000 }; // Valor por defecto
    let camera = { x: 0, y: 0, zoom: 1 };

    // Lógica de selección de skin
    skinOptions.forEach(option => {
        option.addEventListener('click', () => {
            skinOptions.forEach(opt => opt.classList.remove('selected'));
            option.classList.add('selected');
            selectedSkin = option.dataset.skin;
        });
    });
    // Seleccionar el primero por defecto
    skinOptions[0].classList.add('selected');


    // Unirse al juego
    playButton.addEventListener('click', () => {
        const name = playerNameInput.value || 'Anónimo';
        
        // Enviar nombre y skin al servidor
        socket.emit('playerJoin', { name, skin: selectedSkin });

        // Ocultar pantalla de inicio
        startScreen.style.opacity = '0';
        setTimeout(() => {
            startScreen.style.display = 'none';
        }, 500); // Coincide con la transición de CSS
    });

    // Bienvenida del servidor
    socket.on('welcome', (data) => {
        playerID = data.playerID;
        worldSize = { width: data.worldSize, height: data.worldSize };
        canvas.width = window.innerWidth;
        canvas.height = window.innerHeight;
        console.log(`Conectado con ID: ${playerID}`);
        requestAnimationFrame(draw);
    });

    // Actualización del estado del juego
    socket.on('gameStateUpdate', (state) => {
        gameState = state;

        // Precargar las imágenes de los skins de los jugadores que vemos
        if (state.players) {
            state.players.forEach(p => {
                if (p.skin && p.skin !== 'none' && !skinImages[p.skin]) {
                    const img = new Image();
                    img.src = p.skin;
                    skinImages[p.skin] = img;
                }
            });
        }
    });

    // Muerte del jugador
    socket.on('death', () => {
        // Mostrar de nuevo la pantalla de inicio
        startScreen.style.display = 'flex';
        setTimeout(() => {
            startScreen.style.opacity = '1';
        }, 50);
    });

    // Capturar movimiento del ratón
    window.addEventListener('mousemove', (e) => {
        const rect = canvas.getBoundingClientRect();
        // Traducir coordenadas del ratón en pantalla a coordenadas del mundo del juego
        if (gameState.players) {
            const player = gameState.players.find(p => p.baseID === playerID);
            if (player) {
                mousePos.x = e.clientX - rect.left - canvas.width / 2 + player.x;
                mousePos.y = e.clientY - rect.top - canvas.height / 2 + player.y;
            }
        }
    });

    // Enviar la posición del ratón al servidor a intervalos regulares
    setInterval(() => {
        if (playerID) {
            socket.emit('playerInput', { mouseX: mousePos.x, mouseY: mousePos.y });
        }
    }, 1000 / 60); // 60 veces por segundo

    // Capturar acciones del jugador (dividirse)
    window.addEventListener('keydown', (e) => {
        if (e.code === 'Space' && playerID) {
            socket.emit('playerAction', { type: 'split', target: mousePos });
        }
    });

    // Dibujar el juego
    function draw() {
        if (!playerID || !gameState.players) {
            requestAnimationFrame(draw);
            return;
        }

        // Lógica de cámara (centrar en el jugador)
        const playerCells = gameState.players.filter(p => p.baseID === playerID);
        if (playerCells.length > 0) {
            const player = playerCells[0]; // Centrar en la primera célula
            camera.x = player.x;
            camera.y = player.y;
        }

        // Limpiar canvas
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        
        // Guardar estado y mover el origen
        ctx.save();
        ctx.translate(canvas.width / 2, canvas.height / 2);
        // Aquí iría el zoom si lo implementas
        ctx.translate(-camera.x, -camera.y);

        // Dibujar bordes del mundo (opcional)
        ctx.strokeStyle = 'black';
        ctx.lineWidth = 5;
        ctx.strokeRect(0, 0, worldSize.width, worldSize.height);

        // Dibujar todos los elementos del juego (comida, jugadores, etc.)
        // Esta parte es un placeholder, necesitarás tu lógica de renderizado aquí
        // Por ejemplo, para dibujar jugadores:
        (gameState.players || []).forEach(p => {
            ctx.save(); // Guardar el estado del contexto (importante para el clipping)
            ctx.beginPath();
            ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);

            // Comprobar si el jugador tiene un skin y si la imagen está cargada
            if (p.skin && p.skin !== 'none' && skinImages[p.skin] && skinImages[p.skin].complete) {
                ctx.clip(); // Recortar el área de dibujo a la forma del círculo
                const img = skinImages[p.skin];
                // Dibujar la imagen centrada y escalada para llenar el círculo
                ctx.drawImage(img, p.x - p.radius, p.y - p.radius, p.radius * 2, p.radius * 2);
            } else {
                // Si no hay skin o no ha cargado, usar el color de respaldo
                ctx.fillStyle = p.color;
                ctx.fill();
            }

            ctx.restore(); // Restaurar el contexto para eliminar el recorte
        });

        // Aquí iría el resto de tu lógica de dibujado (comida, masa, etc.)


        // Restaurar el estado del canvas
        ctx.restore();

        requestAnimationFrame(draw);
    }
});