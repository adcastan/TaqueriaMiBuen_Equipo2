/*
 * Funciones compartidas por todas las pantallas: llamar a los servlets,
 * dar formato al dinero, mostrar avisos y cerrar sesión.
 * Taquería Mi Buen · Punto de Venta
 */

/**
 * Hace una petición a un servlet y regresa la respuesta ya convertida de JSON.
 * Si el servidor contesta con error se lanza un Error con el mensaje que mandó.
 */
async function api(url, metodo = 'GET', datos = null, opcionesExtra = null) {
    const opciones = { method: metodo, headers: {} };
    if (datos !== null) {
        opciones.headers['Content-Type'] = 'application/json';
        opciones.body = JSON.stringify(datos);
    }
    if (opcionesExtra && opcionesExtra.signal) {
        opciones.signal = opcionesExtra.signal;
    }

    let respuesta;
    try {
        respuesta = await fetch(url, opciones);
    } catch (e) {
        // fetch solo falla así cuando no hubo respuesta (sin red, servidor apagado o tiempo agotado).
        // Lo marcamos para que las pantallas ofrezcan reintentar sin perder lo capturado.
        const error = new Error('Sin conexión con el servidor. Intenta de nuevo.');
        error.sinConexion = true;
        if (e && e.name === 'AbortError') {
            error.abortado = true;
        }
        throw error;
    }

    // Si la sesión terminó el filtro contesta 401 y regresamos al login
    if (respuesta.status === 401) {
        window.location.href = 'login.jsp';
        throw new Error('La sesión terminó');
    }
    // 204 = No Content (por ejemplo al marcar listo en cocina)
    if (respuesta.status === 204) {
        return null;
    }

    // Si el servidor contesta con una página de error en HTML, json() falla; avisar de forma clara
    let cuerpo = null;
    try {
        cuerpo = await respuesta.json();
    } catch (e) {
        cuerpo = {error: 'El servidor contestó algo inesperado (' + respuesta.status + ')'};
    }
    if (!respuesta.ok) {
        const error = new Error((cuerpo && cuerpo.error) || 'No se pudo completar la operación');
        error.estado = respuesta.status;
        error.datos = cuerpo;
        throw error;
    }
    return cuerpo;
}

/**
 * Clave al azar para un envío. Si la red falla y se reintenta, se manda la
 * misma clave y el servidor se da cuenta de que es el mismo envío.
 */
function nuevaClaveEnvio() {
    if (window.crypto && crypto.randomUUID) {
        return crypto.randomUUID();
    }
    // Navegadores antiguos o páginas sin https: se arma una manualmente
    return 'env-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12);
}

// 1250 -> "$1,250.00"
function dinero(cantidad) {
    return '$' + Number(cantidad || 0).toLocaleString('es-MX', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    });
}

// "3" para piezas y "0.5 kg" para lo que se vende por kilo
function textoCantidad(cantidad, unidad) {
    return unidad === 'KILO' ? Number(cantidad) + ' kg' : String(Number(cantidad));
}

// Evita que un texto escrito por el usuario se meta como HTML o atributo
function escapar(texto) {
    return String(texto ?? '')
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
        .replaceAll("'", '&#39;');
}

// Muestra un aviso abajo de la pantalla por unos segundos
let temporizadorAviso = null;
// Muestra un aviso abajo de la pantalla por unos segundos (rojo si es error)
function mostrarAviso(mensaje, esError = false, ms = 4500) {
    const aviso = document.getElementById('toast');
    if (!aviso) return;
    aviso.textContent = mensaje;
    aviso.className = esError ? 'show error' : 'show';
    clearTimeout(temporizadorAviso);
    temporizadorAviso = setTimeout(() => aviso.className = '', ms);
}

// Aviso verde destacado para confirmaciones importantes y alertas de parrilla lista
function mostrarAvisoExito(mensaje, ms = 5500) {
    const aviso = document.getElementById('toast');
    if (!aviso) return;
    aviso.textContent = mensaje;
    aviso.className = 'show success';
    clearTimeout(temporizadorAviso);
    temporizadorAviso = setTimeout(() => aviso.className = '', ms);
}

// Campanita suave con Web Audio API (100% offline, 0 archivos externos)
let _audioNotifCtx = null;
function _asegurarAudioNotif() {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!_audioNotifCtx) {
        try {
            _audioNotifCtx = new AudioCtx();
        } catch (e) {
            return null;
        }
    }
    if (_audioNotifCtx.state === 'suspended') {
        _audioNotifCtx.resume().catch(() => {});
    }
    return _audioNotifCtx;
}
document.addEventListener('pointerdown', () => {
    if (_audioNotifCtx && _audioNotifCtx.state === 'suspended') {
        _audioNotifCtx.resume().catch(() => {});
    }
}, { passive: true });

function tocarCampanaNotificacion() {
    const ctx = _asegurarAudioNotif();
    if (!ctx) return;
    try {
        const ahora = ctx.currentTime;
        [[783.99, 0, 0.22], [1046.5, 0.13, 0.36]].forEach(([freq, inicio, dur]) => {
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = 'sine';
            osc.frequency.setValueAtTime(freq, ahora + inicio);
            gain.gain.setValueAtTime(0.001, ahora + inicio);
            gain.gain.exponentialRampToValueAtTime(0.15, ahora + inicio + 0.02);
            gain.gain.exponentialRampToValueAtTime(0.0001, ahora + inicio + dur);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start(ahora + inicio);
            osc.stop(ahora + inicio + dur + 0.02);
        });
    } catch (e) {
        // Si el navegador aún bloquea audio antes del primer toque, continuar silencioso
    }
}

/**
 * Aviso con botón DESHACER (duración configurable, 5 s por defecto).
 * Se usa en lugar de preguntar "¿Estás seguro?" para lo que se puede revertir.
 */
function mostrarDeshacer(mensaje, alDeshacer, ms = 5000) {
    const aviso = document.getElementById('toast');
    if (!aviso) return;
    aviso.innerHTML = '<span>' + escapar(mensaje) + '</span><button type="button">DESHACER</button>';
    aviso.className = 'show';
    aviso.querySelector('button').onclick = () => {
        clearTimeout(temporizadorAviso);
        aviso.className = '';
        alDeshacer();
    };
    clearTimeout(temporizadorAviso);
    temporizadorAviso = setTimeout(() => aviso.className = '', ms);
}

// Abre una ventana (modal) con el HTML que se le pase
function abrirModal(html) {
    const root = document.getElementById('modal-root');
    if (!root) return;
    root.innerHTML =
        '<div class="modal-backdrop"><section class="modal" role="dialog" aria-modal="true">' + html + '</section></div>';
}

// Cierra la ventana que esté abierta
function cerrarModal() {
    const root = document.getElementById('modal-root');
    if (root) {
        root.innerHTML = '';
    }
}

// Tecla Escape cierra cualquier ventana abierta
document.addEventListener('keydown', evento => {
    if (evento.key === 'Escape') {
        const root = document.getElementById('modal-root');
        if (root && root.innerHTML !== '') {
            cerrarModal();
        }
    }
});

// Cierra la sesión en el servidor y regresa al login pase lo que pase
async function cerrarSesion() {
    try {
        await api('logout', 'POST', {});
    } finally {
        window.location.href = 'login.jsp';
    }
}

// Imagen del producto según su categoría
function imagenProducto(categoria) {
    const nombre = (categoria || '').toLowerCase();
    if (nombre.includes('taco')) return 'assets/taco.svg';
    if (nombre.includes('quesadilla')) return 'assets/quesadilla.svg';
    if (nombre.includes('bebida')) return 'assets/bebida.svg';
    return 'assets/asada.svg';
}

// Reloj del encabezado
function actualizarReloj() {
    const reloj = document.getElementById('reloj');
    if (reloj) {
        reloj.textContent = new Date().toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' });
    }
}
actualizarReloj();
setInterval(actualizarReloj, 30000);
