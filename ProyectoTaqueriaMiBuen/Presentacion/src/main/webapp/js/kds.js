/*
 * kds.js - Script de kds.jsp (Monitor de cocina).
 * Cada segundo pide la cola al servidor. Al pedirla el servidor
 * registra el latido de la pantalla, así el sistema sabe que cocina está conectada.
 * Taquería Mi Buen · Punto de Venta
 */

const idTerminal = Number(document.body.dataset.terminal || 1);
// Cada segundo, para que la comanda aparezca de inmediato en cocina
const intervaloRefresco = 1000;
const TIMEOUT_COLA_MS = 5000;
const MAX_RECIENTES = 5;

let cargando = false;
let cola = [];
let ultimaFirmaCola = null;      // evita reescribir el DOM si nada cambió (no se pierden clics)
let comandasConocidas = null;    // null en la primera carga para no sonar al entrar
let conectadoKds = true;         // avisa desconexión solo al cambiar de conectado a desconectado
let recientesDespachadas = [];   // últimas 5 comandas/platillos despachados para regresar a parrilla
let productosAgotadosCache = []; // caché para el filtro del modal "Productos agotados"
let filtroAgotadosTexto = '';
let wakeLockSentinel = null;
let despachandoTeclado = false;

// Preferencia de Modo TV / Manos libres (guardado en localStorage)
let modoTvActivo = false;
try {
    modoTvActivo = localStorage.getItem('cocinaModoTv') === '1';
} catch (e) {
    modoTvActivo = false;
}

function aplicarModoTv() {
    document.body.classList.toggle('kds-manos-libres', modoTvActivo);
    const btn = document.getElementById('btnModoTvCocina');
    if (btn) {
        btn.textContent = modoTvActivo ? 'Modo TV: Manos libres' : 'Modo TV: Apagado';
        btn.className = modoTvActivo ? 'btn primary compact' : 'btn secondary compact';
    }
    const barra = document.getElementById('barraModoTv');
    if (barra) {
        barra.hidden = !modoTvActivo;
    }
}

function alternarModoTv() {
    modoTvActivo = !modoTvActivo;
    try {
        localStorage.setItem('cocinaModoTv', modoTvActivo ? '1' : '0');
    } catch (e) {
        // Sin almacenamiento local disponible
    }
    aplicarModoTv();
    mostrarAviso(modoTvActivo ? 'Modo TV manos libres activado' : 'Modo táctil activado');
}

// Preferencia de campana en cocina (Web Audio API, sin archivos externos)
let sonidoActivo = true;
try {
    sonidoActivo = localStorage.getItem('cocinaSonido') !== '0';
} catch (e) {
    sonidoActivo = true;
}
let audioCtx = null;

// ---------- Screen Wake Lock (evita que la tablet se duerma en servicio) ----------

async function solicitarWakeLock() {
    if (!('wakeLock' in navigator) || !navigator.wakeLock || document.visibilityState !== 'visible') {
        return;
    }
    try {
        wakeLockSentinel = await navigator.wakeLock.request('screen');
        wakeLockSentinel.addEventListener('release', () => {
            wakeLockSentinel = null;
        });
    } catch (e) {
        // Algunos navegadores niegan el wake lock en batería baja o modo ahorro
    }
}

document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
        solicitarWakeLock();
    }
});

// ---------- Audio / Campana con desbloqueo táctil ----------

function asegurarAudioContext() {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return null;
    if (!audioCtx) {
        try {
            audioCtx = new AudioContextClass();
            audioCtx.onstatechange = actualizarBotonSonido;
        } catch (e) {
            return null;
        }
    }
    return audioCtx;
}

function sonidoPendienteDesbloqueo() {
    if (!sonidoActivo) return false;
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return false;
    return !audioCtx || audioCtx.state === 'suspended';
}

function actualizarBotonSonido() {
    const btn = document.getElementById('btnSonidoCocina');
    if (!btn) return;
    if (!sonidoActivo) {
        btn.className = 'btn secondary compact';
        btn.textContent = 'Sonido: No';
    } else if (sonidoPendienteDesbloqueo()) {
        btn.className = 'btn amber compact';
        btn.textContent = 'Activar sonido';
    } else {
        btn.className = 'btn secondary compact';
        btn.textContent = 'Sonido: Sí';
    }
}

function desbloquearAudio() {
    if (!sonidoActivo) return;
    const ctx = asegurarAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
        ctx.resume().then(actualizarBotonSonido).catch(() => actualizarBotonSonido());
    } else {
        actualizarBotonSonido();
    }
}

// Cualquier toque en la pantalla desbloquea el audio en iPad / Android
document.addEventListener('pointerdown', desbloquearAudio, { passive: true });

function alternarSonido() {
    if (sonidoActivo && sonidoPendienteDesbloqueo()) {
        desbloquearAudio();
        tocarCampana();
        return;
    }
    sonidoActivo = !sonidoActivo;
    try {
        localStorage.setItem('cocinaSonido', sonidoActivo ? '1' : '0');
    } catch (e) {
        // Navegador sin almacenamiento local disponible
    }
    if (sonidoActivo) {
        desbloquearAudio();
        tocarCampana();
    }
    actualizarBotonSonido();
}

// Campana suave generada con Web Audio API (0 archivos externos)
function tocarCampana() {
    if (!sonidoActivo) return;
    const ctx = asegurarAudioContext();
    if (!ctx) return;
    try {
        if (ctx.state === 'suspended') {
            ctx.resume().then(actualizarBotonSonido).catch(() => {});
        }
        const ahora = ctx.currentTime;
        [[880, 0, 0.22], [1174.66, 0.12, 0.34]].forEach(([freq, inicio, dur]) => {
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = 'sine';
            osc.frequency.setValueAtTime(freq, ahora + inicio);
            gain.gain.setValueAtTime(0.001, ahora + inicio);
            gain.gain.exponentialRampToValueAtTime(0.18, ahora + inicio + 0.02);
            gain.gain.exponentialRampToValueAtTime(0.0001, ahora + inicio + dur);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start(ahora + inicio);
            osc.stop(ahora + inicio + dur + 0.02);
        });
    } catch (e) {
        // Si el navegador aún requiere interacción previa, continuar sin error
    }
    actualizarBotonSonido();
}

// ---------- Cola de preparación ----------

/**
 * GET /api/kds?terminal=1 con timeout de 5 s (AbortController) para nunca quedarse congelado.
 */
async function cargarCola() {
    if (cargando) {
        return;
    }
    cargando = true;
    const controlador = new AbortController();
    const temporizador = setTimeout(() => controlador.abort(), TIMEOUT_COLA_MS);
    try {
        const nuevaCola = await api('api/kds?terminal=' + idTerminal, 'GET', null, { signal: controlador.signal });
        const lista = Array.isArray(nuevaCola) ? nuevaCola : [];
        const firma = JSON.stringify(lista);
        const clavesActuales = new Set(lista.map(d => d.idPedido + '-' + d.ronda));
        const clavesNuevas = new Set();

        if (comandasConocidas !== null) {
            for (const clave of clavesActuales) {
                if (!comandasConocidas.has(clave)) {
                    clavesNuevas.add(clave);
                }
            }
        }
        comandasConocidas = clavesActuales;

        if (clavesNuevas.size > 0) {
            tocarCampana();
        }

        if (firma !== ultimaFirmaCola) {
            cola = lista;
            ultimaFirmaCola = firma;
            dibujarCola(clavesNuevas);
        }

        const badge = document.getElementById('ultimaActualizacion');
        badge.className = 'pill green';
        badge.textContent =
                'Actualizado ' + new Date().toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
        if (!conectadoKds) {
            conectadoKds = true;
            mostrarAviso('Conexión restablecida con cocina');
        }
    } catch (e) {
        const badge = document.getElementById('ultimaActualizacion');
        badge.className = 'pill red';
        badge.textContent = 'Sin conexión';
        if (conectadoKds) {
            conectadoKds = false;
            mostrarAviso(e.sinConexion ? 'Sin conexión con el servidor' : ('Sin conexión con el servidor: ' + e.message), true);
        }
    } finally {
        clearTimeout(temporizador);
        cargando = false;
    }
}

// Minutos de espera para cambiar el color de la comanda.
// A tiempo = verde, atención = ámbar, tarde = rojo. Se mide desde que se mandó a cocina.
const MINUTOS_ATENCION = 8;
const MINUTOS_TARDE = 15;

// Nombres cortos de los canales para la cabeza de la comanda
const CANALES = {
    MESA: '',
    MOSTRADOR: 'Mostrador',
    TELEFONO: 'Teléfono',
    WHATSAPP: 'WhatsApp',
    DIDI_FOOD: 'DiDi Food',
    UBER_EATS: 'Uber Eats'
};

/**
 * Junta los productos de la cola por comanda (mismo pedido y misma ronda),
 * porque la parrilla trabaja por mesa, no producto por producto. Las comandas
 * quedan de la más vieja a la más nueva (orden de turno).
 */
function agruparPorComanda(detalles) {
    const comandas = [];
    const porClave = {};
    for (const d of detalles) {
        const clave = d.idPedido + '-' + d.ronda;
        if (!porClave[clave]) {
            porClave[clave] = {
                clave: clave,
                idPedido: d.idPedido,
                destino: d.destino,
                canal: d.canal || '',
                tipo: d.tipo || '',
                estadoPedido: d.estadoPedido || '',
                ronda: d.ronda,
                minutos: 0,
                productos: []
            };
            comandas.push(porClave[clave]);
        }
        porClave[clave].productos.push(d);
        if (d.estadoPedido && !porClave[clave].estadoPedido) {
            porClave[clave].estadoPedido = d.estadoPedido;
        }
        if (d.tipo && !porClave[clave].tipo) {
            porClave[clave].tipo = d.tipo;
        }
        // La comanda espera lo que espera su producto más viejo
        porClave[clave].minutos = Math.max(porClave[clave].minutos, d.minutosEspera || 0);
    }
    return comandas;
}

/**
 * Tira "En plancha": cuántos de cada producto faltan en TODAS las comandas,
 * ordenados de mayor a menor cantidad para echar la carne en tanda.
 */
function dibujarEnPlancha() {
    const totales = {};
    const sumar = (nombre, cantidad) => { totales[nombre] = (totales[nombre] || 0) + cantidad; };
    for (const d of cola) {
        const cantidad = Number(d.cantidad);
        if (d.piezas && d.piezas.length) {
            for (const pieza of d.piezas) {
                const partes = String(pieza || '').split(' x ');
                if (partes.length >= 2) {
                    const cantPieza = Number(partes[0]);
                    const nombrePieza = partes.slice(1).join(' x ');
                    if (!isNaN(cantPieza) && nombrePieza) {
                        sumar(nombrePieza, cantPieza * cantidad);
                    }
                }
            }
        } else {
            sumar(d.producto + (d.unidadVenta === 'KILO' ? ' (kg)' : ''), cantidad);
        }
    }
    const nombres = Object.keys(totales).sort((a, b) => totales[b] - totales[a]);
    document.getElementById('enPlancha').innerHTML = nombres.length
            ? 'EN PLANCHA:' + nombres.map(n => '<span>' + Number(totales[n].toFixed(3)) + ' x ' + escapar(n) + '</span>').join('')
            : '';
}

// Badges grandes y contrastados legibles a 2-3 metros entre humo/calor
function badgesComanda(c) {
    const chips = [];
    if (c.canal === 'UBER_EATS') {
        chips.push('<span class="kds-badge badge-uber">UBER EATS</span>');
    } else if (c.canal === 'DIDI_FOOD') {
        chips.push('<span class="kds-badge badge-didi">DIDI FOOD</span>');
    } else if (c.tipo === 'DOMICILIO') {
        chips.push('<span class="kds-badge badge-domicilio">DOMICILIO</span>');
    } else if (c.tipo === 'LLEVAR') {
        chips.push('<span class="kds-badge badge-llevar">PARA LLEVAR · EMPAQUE</span>');
    }
    if (c.estadoPedido === 'PAGADO') {
        chips.push('<span class="kds-badge badge-pagado">PAGADO</span>');
    }
    if (Number(c.ronda) > 1) {
        chips.push('<span class="kds-badge badge-ronda">RONDA ' + c.ronda + '</span>');
    }
    return chips.length ? '<div class="kds-badges">' + chips.join('') + '</div>' : '';
}

function claseTipoComanda(c) {
    if (c.canal === 'UBER_EATS') return ' comanda-uber';
    if (c.canal === 'DIDI_FOOD') return ' comanda-didi';
    if (c.tipo === 'DOMICILIO') return ' comanda-domicilio';
    if (c.tipo === 'LLEVAR') return ' comanda-llevar';
    return ' comanda-comedor';
}

// Pinta una tarjeta por comanda con botón directo COMANDA LISTA siempre visible
function dibujarCola(clavesNuevas = new Set()) {
    const comandas = agruparPorComanda(cola);
    const numComandas = comandas.length;
    const numPlatillos = cola.length;
    document.getElementById('totalPendientes').textContent =
            numComandas + (numComandas === 1 ? ' comanda' : ' comandas')
            + ' · ' + numPlatillos + (numPlatillos === 1 ? ' platillo' : ' platillos');

    dibujarEnPlancha();
    const contenedor = document.getElementById('cola');
    if (cola.length === 0) {
        contenedor.innerHTML = '<div class="empty"><strong>Sin pendientes</strong><p>Cuando llegue una comanda aparecerá aquí.</p></div>';
        return;
    }
    contenedor.innerHTML = comandas.map(c => {
        const urgencia = c.minutos >= MINUTOS_TARDE ? ' tarde' : (c.minutos >= MINUTOS_ATENCION ? ' atencion' : '');
        const tipoClase = claseTipoComanda(c);
        const animacion = clavesNuevas.has(c.clave) ? ' comanda-nueva' : '';
        const canal = CANALES[c.canal] ? ' · ' + CANALES[c.canal] : '';
        const hayEnCola = c.productos.some(d => d.estado === 'PENDIENTE');
        const botonEmpezar = hayEnCola
                ? '<button class="btn secondary compact boton-empezar" onclick="cambiarComanda(' + c.idPedido + ', ' + c.ronda + ', \'EN_PREPARACION\', this)">Empezar</button>'
                : '';
        const botonLista = '<button class="btn primary boton-comanda" onclick="cambiarComanda(' + c.idPedido + ', ' + c.ronda + ', \'LISTO\', this)">COMANDA LISTA</button>';

        return '<article class="comanda' + tipoClase + urgencia + animacion + '">'
                + '<header class="comanda-cabeza"><div class="comanda-titulo">'
                + '<h3>' + escapar(c.destino) + '</h3>'
                + badgesComanda(c)
                + '<small>Ronda ' + c.ronda + canal + '</small></div>'
                + '<span class="minutos">' + c.minutos + ' min</span></header>'
                + c.productos.map(renglonCocina).join('')
                + '<div class="pie-comanda">' + botonEmpezar + botonLista + '</div>'
                + '</article>';
    }).join('');
}

/**
 * Un producto de la comanda. Cantidad en pastilla gigante y notas en amarillo intenso.
 */
function renglonCocina(d) {
    const cantidadTexto = textoCantidad(d.cantidad, d.unidadVenta);
    const cantidadPastilla = d.unidadVenta === 'KILO' ? cantidadTexto : (cantidadTexto + 'x');
    const preparando = d.estado === 'EN_PREPARACION';
    let resaltados = '';
    if (d.piezas && d.piezas.length) resaltados += '<span class="resaltado resaltado-pieza">' + escapar(d.piezas.join(', ')) + '</span> ';
    if (d.extras && d.extras.length) {
        const nombresExtras = d.extras.map(e => typeof e === 'string' ? e : (e && e.nombre ? e.nombre : '')).filter(Boolean);
        if (nombresExtras.length) {
            resaltados += '<span class="resaltado">' + escapar(nombresExtras.join(', ')) + '</span> ';
        }
    }
    if (d.notaCocina) resaltados += '<span class="resaltado resaltado-nota">' + escapar(d.notaCocina) + '</span>';
    const boton = '<button class="btn secondary compact boton-renglon-listo" onclick="cambiarEstado(' + d.idDetalle + ', \'LISTO\', this)">✓ Listo</button>';
    return '<div class="renglon-cocina' + (preparando ? ' preparando' : '') + '">'
            + '<div class="renglon-cocina-info"><h4><span class="kds-cant">' + escapar(cantidadPastilla) + '</span><span class="kds-platillo">' + escapar(d.producto) + '</span></h4>'
            + (resaltados ? '<p class="renglon-notas">' + resaltados + '</p>' : '') + '</div>'
            + boton + '</div>';
}

// ---------- Deshacer y Recientes (últimas 5 despachadas) ----------

function registrarReciente(entrada) {
    recientesDespachadas = recientesDespachadas.filter(r =>
            !(r.tipo === entrada.tipo && r.idPedido === entrada.idPedido && r.ronda === entrada.ronda && r.idDetalle === entrada.idDetalle));
    recientesDespachadas.unshift(entrada);
    if (recientesDespachadas.length > MAX_RECIENTES) {
        recientesDespachadas = recientesDespachadas.slice(0, MAX_RECIENTES);
    }
    actualizarBotonRecientes();
}

function actualizarBotonRecientes() {
    const btn = document.getElementById('btnRecientesCocina');
    if (!btn) return;
    btn.textContent = recientesDespachadas.length > 0
            ? 'Recientes (' + recientesDespachadas.length + ')'
            : 'Recientes';
}

async function deshacerComanda(idPedido, ronda, desdeModal = false) {
    try {
        await api('api/kds/comandas/' + idPedido + '/' + ronda + '/deshacer', 'POST', {});
        recientesDespachadas = recientesDespachadas.filter(r => !(r.tipo === 'COMANDA' && r.idPedido === idPedido && r.ronda === ronda));
        actualizarBotonRecientes();
        if (desdeModal) {
            cerrarModal();
        }
        await cargarCola();
        mostrarAviso('Comanda regresada a parrilla');
    } catch (e) {
        mostrarAviso(e.message, true);
    }
}

async function deshacerDetalle(idDetalle, desdeModal = false) {
    try {
        await api('api/kds/detalles/' + idDetalle + '/deshacer', 'POST', {});
        recientesDespachadas = recientesDespachadas.filter(r => !(r.tipo === 'DETALLE' && r.idDetalle === idDetalle));
        actualizarBotonRecientes();
        if (desdeModal) {
            cerrarModal();
        }
        await cargarCola();
        mostrarAviso('Platillo regresado a parrilla');
    } catch (e) {
        mostrarAviso(e.message, true);
    }
}

function abrirRecientes() {
    if (recientesDespachadas.length === 0) {
        abrirModal('<div class="modal-basic"><h2>Recientes</h2>'
                + '<p>Aún no se ha despachado ninguna comanda en esta sesión.</p>'
                + '<button class="btn secondary full" onclick="cerrarModal()">Cerrar</button></div>');
        return;
    }
    const filas = recientesDespachadas.map((r, idx) => {
        const accion = r.tipo === 'COMANDA'
                ? 'deshacerComanda(' + r.idPedido + ', ' + r.ronda + ', true)'
                : 'deshacerDetalle(' + r.idDetalle + ', true)';
        return '<div class="renglon-reciente">'
                + '<div><strong>' + escapar(r.destino) + ' · Ronda ' + r.ronda + '</strong>'
                + '<small>' + escapar(r.resumen) + ' · ' + escapar(r.hora) + '</small></div>'
                + '<button class="btn amber compact" type="button" onclick="' + accion + '">Regresar a parrilla</button>'
                + '</div>';
    }).join('');
    abrirModal('<div class="modal-basic"><h2>Últimas despachadas</h2>'
            + '<p>Si marcaste una comanda por error, regrésala a la parrilla con un toque.</p>'
            + '<div class="lista-recientes">' + filas + '</div>'
            + '<button class="btn secondary full" onclick="cerrarModal()">Cerrar</button></div>');
}

/**
 * POST /api/kds/detalles/{id}/estado con EN_PREPARACION o LISTO.
 */
async function cambiarEstado(idDetalle, estado, btn) {
    if (btn) {
        if (btn.disabled) return;
        btn.disabled = true;
    }
    const detalleInfo = cola.find(d => d.idDetalle === idDetalle);
    try {
        await api('api/kds/detalles/' + idDetalle + '/estado', 'POST', {estado: estado});
        if (estado === 'LISTO' && detalleInfo) {
            const resumen = textoCantidad(detalleInfo.cantidad, detalleInfo.unidadVenta) + ' x ' + detalleInfo.producto;
            const hora = new Date().toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' });
            registrarReciente({
                tipo: 'DETALLE',
                idDetalle: idDetalle,
                idPedido: detalleInfo.idPedido,
                ronda: detalleInfo.ronda,
                destino: detalleInfo.destino,
                resumen: resumen,
                hora: hora
            });
            mostrarDeshacer(resumen + ' (' + detalleInfo.destino + ') listo', () => deshacerDetalle(idDetalle, false), 10000);
        }
    } catch (e) {
        mostrarAviso(e.message, true);
        if (btn) btn.disabled = false;
    }
    await cargarCola();
}

/**
 * "Empezar" o "Comanda lista": un solo toque cambia todos los productos de esa mesa y ronda.
 */
async function cambiarComanda(idPedido, ronda, estado, btn) {
    if (btn) {
        if (btn.disabled) return;
        btn.disabled = true;
        btn.textContent = 'ACTUALIZANDO...';
    }
    const productosComanda = cola.filter(d => d.idPedido === idPedido && d.ronda === ronda);
    const destino = productosComanda.length ? productosComanda[0].destino : ('Pedido #' + idPedido);
    const resumen = productosComanda.map(d => textoCantidad(d.cantidad, d.unidadVenta) + ' ' + d.producto).join(', ');
    try {
        await api('api/kds/comandas/' + idPedido + '/' + ronda + '/estado', 'POST', {estado: estado});
        if (estado === 'LISTO') {
            const hora = new Date().toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' });
            registrarReciente({
                tipo: 'COMANDA',
                idDetalle: 0,
                idPedido: idPedido,
                ronda: ronda,
                destino: destino,
                resumen: resumen || 'Comanda completa',
                hora: hora
            });
            mostrarDeshacer(destino + ' lista', () => deshacerComanda(idPedido, ronda, false), 10000);
        }
    } catch (e) {
        mostrarAviso(e.message, true);
        if (btn) {
            btn.disabled = false;
            btn.textContent = estado === 'LISTO' ? 'COMANDA LISTA' : 'Empezar';
        }
    }
    await cargarCola();
}

// ---------- Productos agotados (con búsqueda, scroll persistente y contador en header) ----------

function actualizarContadorAgotados(productos) {
    const btn = document.getElementById('btnAgotadosCocina');
    if (!btn || !Array.isArray(productos)) return;
    const n = productos.filter(p => !p.disponible).length;
    btn.textContent = n > 0 ? 'PRODUCTOS AGOTADOS (' + n + ')' : 'PRODUCTOS AGOTADOS';
}

async function consultarContadorAgotados() {
    try {
        const productos = await api('api/kds/productos');
        if (Array.isArray(productos)) {
            productosAgotadosCache = productos;
            actualizarContadorAgotados(productos);
        }
    } catch (e) {
        // Silencioso: la cola principal ya reporta estado de conexión
    }
}

function renderListaAgotados() {
    const cont = document.getElementById('listaAgotadosCocina');
    if (!cont) return;
    const scrollPrevio = cont.scrollTop;
    const q = (filtroAgotadosTexto || '').trim().toLowerCase();
    const ordenados = [...productosAgotadosCache]
            .filter(p => !q || String(p.nombre || '').toLowerCase().includes(q))
            .sort((a, b) => {
                if (a.disponible !== b.disponible) return a.disponible ? 1 : -1;
                return String(a.nombre || '').localeCompare(String(b.nombre || ''), 'es-MX');
            });

    if (ordenados.length === 0) {
        cont.innerHTML = '<div class="empty">Sin productos con ese nombre.</div>';
        return;
    }
    cont.innerHTML = ordenados.map(p =>
            '<div class="renglon-agotado">'
            + '<strong>' + escapar(p.nombre) + '</strong>'
            + '<span class="pill ' + (p.disponible ? 'green' : 'red') + '">' + (p.disponible ? 'Disponible' : 'Agotado') + '</span>'
            + (p.disponible
                ? '<button class="btn outline" onclick="cambiarDisponible(' + p.idProducto + ', false, this)">Marcar agotado</button>'
                : '<button class="btn primary" onclick="cambiarDisponible(' + p.idProducto + ', true, this)">Marcar disponible</button>')
            + '</div>').join('');
    cont.scrollTop = scrollPrevio;
}

function filtrarAgotados(texto) {
    filtroAgotadosTexto = texto || '';
    renderListaAgotados();
}

async function abrirAgotados(preservarEstado = false) {
    const listaPrevia = document.getElementById('listaAgotadosCocina');
    const scrollPrevio = preservarEstado && listaPrevia ? listaPrevia.scrollTop : 0;
    if (!preservarEstado) {
        filtroAgotadosTexto = '';
    }
    let productos;
    try {
        productos = await api('api/kds/productos');
    } catch (e) {
        mostrarAviso(e.message, true);
        return;
    }
    productosAgotadosCache = Array.isArray(productos) ? productos : [];
    actualizarContadorAgotados(productosAgotadosCache);

    if (preservarEstado && listaPrevia) {
        renderListaAgotados();
        listaPrevia.scrollTop = scrollPrevio;
        return;
    }

    abrirModal('<div class="modal-basic ventana-agotados"><h2>Productos agotados</h2>'
            + '<p>Si se acaba algo, márcalo como agotado. El mesero ya no podrá pedirlo hasta que lo marques disponible.</p>'
            + '<input id="filtroAgotados" class="search-field" type="search" placeholder="Buscar producto..." value="' + escapar(filtroAgotadosTexto) + '" oninput="filtrarAgotados(this.value)">'
            + '<div class="lista-agotados" id="listaAgotadosCocina"></div>'
            + '<button class="btn secondary full" onclick="cerrarModal()">Cerrar</button></div>');
    renderListaAgotados();
}

// Marca el producto y vuelve a pintar la lista preservando búsqueda y posición de scroll
async function cambiarDisponible(idProducto, disponible, btn) {
    if (btn) {
        if (btn.disabled) return;
        btn.disabled = true;
    }
    try {
        await api('api/kds/productos/' + idProducto + '/disponible', 'POST', {disponible: disponible});
        await abrirAgotados(true);
    } catch (e) {
        mostrarAviso(e.message, true);
        if (btn) btn.disabled = false;
    }
}

// ---------- Atajos de teclado / pedal USB manos libres ----------

document.addEventListener('keydown', async evento => {
    if (evento.repeat || evento.ctrlKey || evento.metaKey || evento.altKey) return;
    if (document.querySelector('#modal-root .modal-backdrop')) return;
    const tag = document.activeElement ? document.activeElement.tagName : '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

    const tecla = evento.key;
    if (evento.code === 'Space' || tecla === ' ' || tecla === 'Enter') {
        evento.preventDefault();
        if (despachandoTeclado) return;
        const comandas = agruparPorComanda(cola);
        if (comandas.length === 0) return;
        despachandoTeclado = true;
        try {
            await cambiarComanda(comandas[0].idPedido, comandas[0].ronda, 'LISTO', null);
        } finally {
            despachandoTeclado = false;
        }
    } else if (tecla === 'Backspace' || tecla === 'z' || tecla === 'Z') {
        evento.preventDefault();
        if (despachandoTeclado) return;
        if (recientesDespachadas.length === 0) {
            mostrarAviso('No hay comandas recientes para deshacer');
            return;
        }
        const ultima = recientesDespachadas[0];
        despachandoTeclado = true;
        try {
            if (ultima.tipo === 'COMANDA') {
                await deshacerComanda(ultima.idPedido, ultima.ronda, false);
            } else {
                await deshacerDetalle(ultima.idDetalle, false);
            }
        } finally {
            despachandoTeclado = false;
        }
    }
});

/**
 * El latido se manda cada vez que se pide la cola.
 */
function enviarLatido() {
    cargarCola();
}

aplicarModoTv();
actualizarBotonSonido();
actualizarBotonRecientes();
solicitarWakeLock();
cargarCola();
consultarContadorAgotados();
setInterval(enviarLatido, intervaloRefresco);
setInterval(consultarContadorAgotados, 30000);
