/*
 * mesas.js - Script de mesas.jsp.
 * Carga el mapa de mesas y lo vuelve a pedir cada pocos segundos para ver
 * los cambios que hacen otros meseros.
 * Taquería Mi Buen · Punto de Venta
 */

// Cada cuántos milisegundos se actualiza el mapa
const intervaloRefresco = 3000;
// Para no encimar consultas si la red anda lenta
let cargando = false;
// Evita repetir el aviso de red cada 3 segundos
let conectadoMesas = true;
// Evita doble clic al separar una mesa
let separandoMesa = false;
// Últimas mesas que llegaron, para saber a qué mesa principal ir al tocar una unida
let mesasActuales = [];
let ultimaFirmaMesas = null;
let ultimaFirmaOtros = null;
// Estado previo de parrilla por mesa y por pedido sin mesa (null en primera carga para no sonar al entrar)
let estadoCocinaMesas = null;
let estadoCocinaOtros = null;

function infoParrilla(item) {
    const pendientes = Number((item && item.pendientesCocina) || 0);
    const listos = Number((item && item.listosCocina) || 0);
    const total = item && item.totalParrilla != null ? Number(item.totalParrilla || 0) : (pendientes + listos);
    return { pendientes, listos, total };
}

function etiquetaDestinoAlerta(p) {
    const raw = String(p.destino || '').trim();
    if (p.tipo === 'LLEVAR') {
        const nombre = raw.replace(/^Para llevar\s*[:·-]?\s*/i, '').trim();
        return nombre ? ('Para llevar (' + nombre + ')') : 'Para llevar';
    }
    return raw || ('Pedido #' + p.idPedido);
}

function detectarAlertasParrilla(mesas, otros) {
    const alertas = [];

    const nuevoMapaMesas = {};
    for (const m of (mesas || [])) {
        if (m.juntoAMesa) continue;
        const info = infoParrilla(m);
        nuevoMapaMesas[m.idMesa] = info;
        if (estadoCocinaMesas !== null) {
            const prev = estadoCocinaMesas[m.idMesa];
            if (prev && prev.pendientes > 0 && info.pendientes === 0 && info.total > 0 && m.estado !== 'DISPONIBLE') {
                alertas.push('🔔 ¡Mesa ' + m.numero + ' LISTA en parrilla!');
            }
        }
    }
    estadoCocinaMesas = nuevoMapaMesas;

    const nuevoMapaOtros = {};
    for (const p of (otros || [])) {
        const info = infoParrilla(p);
        nuevoMapaOtros[p.idPedido] = info;
        if (estadoCocinaOtros !== null) {
            const prev = estadoCocinaOtros[p.idPedido];
            if (prev && prev.pendientes > 0 && info.pendientes === 0 && info.total > 0) {
                alertas.push('🔔 ¡' + etiquetaDestinoAlerta(p) + ' LISTO!');
            }
        }
    }
    estadoCocinaOtros = nuevoMapaOtros;

    if (alertas.length > 0) {
        tocarCampanaNotificacion();
        mostrarAvisoExito(alertas.join(' · '), 7000);
    }
}

/**
 * Pide las mesas a MesaServlet (GET /api/mesas) y las dibuja.
 * También pide los pedidos activos para mostrar los de llevar y domicilio.
 */
async function cargarMesas(esRefresco = false) {
    if (cargando || (esRefresco && document.hidden)) {
        return;
    }
    cargando = true;
    try {
        const [mesas, pedidos] = await Promise.all([
            api('api/mesas'),
            api('api/pedidos')
        ]);
        const otros = (pedidos || []).filter(p => p.tipo !== 'LOCAL');

        detectarAlertasParrilla(mesas, otros);

        const firmaMesas = JSON.stringify(mesas);
        if (firmaMesas !== ultimaFirmaMesas) {
            ultimaFirmaMesas = firmaMesas;
            dibujarMesas(mesas);
        }

        const firmaOtros = JSON.stringify(otros);
        if (firmaOtros !== ultimaFirmaOtros) {
            ultimaFirmaOtros = firmaOtros;
            dibujarOtrosPedidos(otros);
        }
        conectadoMesas = true;
    } catch (e) {
        if (conectadoMesas || !esRefresco) {
            mostrarAviso(e.message, true);
        }
        conectadoMesas = false;
    } finally {
        cargando = false;
    }
}

// Actualiza la leyenda con conteos en vivo y total acumulado en mesas activas
function actualizarLeyendaMesas(mesas) {
    let libres = 0;
    let ocupadas = 0;
    let porCobrar = 0;
    let totalActivo = 0;
    for (const m of mesas) {
        if (m.estado === 'DISPONIBLE') {
            libres++;
        } else if (m.estado === 'PENDIENTE_PAGO') {
            porCobrar++;
        } else {
            ocupadas++;
        }
        if (!m.juntoAMesa && m.estado !== 'DISPONIBLE' && m.total !== undefined) {
            totalActivo += Number(m.total || 0);
        }
    }
    const elLibres = document.getElementById('cuentaLibres');
    const elOcupadas = document.getElementById('cuentaOcupadas');
    const elPorCobrar = document.getElementById('cuentaPorCobrar');
    const elTotal = document.getElementById('totalMesasActivas');
    if (elLibres) elLibres.textContent = libres + (libres === 1 ? ' libre' : ' libres');
    if (elOcupadas) elOcupadas.textContent = ocupadas + (ocupadas === 1 ? ' ocupada' : ' ocupadas');
    if (elPorCobrar) elPorCobrar.textContent = porCobrar + ' por cobrar';
    if (elTotal) {
        elTotal.hidden = totalActivo <= 0;
        elTotal.textContent = 'En mesas: ' + dinero(totalActivo);
    }
}

function badgeParrillaHtml(item) {
    const info = infoParrilla(item);
    if (info.total > 0 && info.pendientes === 0) {
        return '<span class="badge-parrilla-listo">✓ LISTO EN PARRILLA</span>';
    }
    if (info.pendientes > 0) {
        return '<span class="badge-parrilla-pendiente">En parrilla (' + info.pendientes + ')</span>';
    }
    return '';
}

// Pinta las mesas con su color según su estado
function dibujarMesas(mesas) {
    actualizarLeyendaMesas(mesas);
    const contenedor = document.getElementById('mapaMesas');
    if (mesas.length === 0) {
        contenedor.innerHTML = '<div class="empty">No hay mesas registradas</div>';
        return;
    }
    // Cada estado tiene su color: verde libre, rojo ocupada, ámbar falta cobrar
    const vistas = {
        DISPONIBLE: {clase: '', texto: 'Libre'},
        OCUPADA: {clase: 'occupied', texto: 'Ocupada'},
        PENDIENTE_PAGO: {clase: 'pending', texto: 'Pidió la cuenta'}
    };
    mesasActuales = mesas;
    contenedor.innerHTML = mesas.map(mesa => {
        const vista = vistas[mesa.estado] || vistas.OCUPADA;
        const numero = String(mesa.numero).padStart(2, '0');
        // Solo lo necesario: libre dice para cuántos es; ocupada, cuánto lleva
        let detalle = 'Para ' + mesa.capacidad + ' personas';
        if (mesa.juntoAMesa) {
            // Mesa pegada a otra: se ve del mismo color con la leyenda
            detalle = 'Junto a mesa ' + mesa.juntoAMesa;
        } else if (mesa.estado !== 'DISPONIBLE' && mesa.total !== undefined) {
            detalle = dinero(mesa.total) + (mesa.cuentas > 1 ? ' · ' + mesa.cuentas + ' cuentas' : '');
        }
        const infoP = infoParrilla(mesa);
        const mostrarParrilla = mesa.estado !== 'DISPONIBLE' && !mesa.juntoAMesa;
        const badgeParrilla = mostrarParrilla ? badgeParrillaHtml(mesa) : '';
        const claseLista = (mostrarParrilla && infoP.total > 0 && infoP.pendientes === 0) ? ' parrilla-lista' : '';
        return '<button class="table-tile ' + vista.clase + (mesa.juntoAMesa ? ' joined' : '') + claseLista + '" onclick="seleccionarMesa(' + mesa.idMesa + ')">'
                + '<span class="table-number">' + numero + '</span>'
                + '<div class="table-tile-top"><strong>Mesa ' + mesa.numero + '</strong>'
                + '<span class="table-state">' + vista.texto + '</span></div>'
                + badgeParrilla
                + '<small>' + detalle + '</small>'
                + '</button>';
    }).join('');
}

// Pinta abajo los pedidos para llevar y a domicilio que siguen activos con alto contraste
function dibujarOtrosPedidos(pedidos) {
    const contenedor = document.getElementById('otrosPedidos');
    if (pedidos.length === 0) {
        contenedor.innerHTML = '<p class="muted">No hay pedidos para llevar o a domicilio activos.</p>';
        return;
    }
    contenedor.innerHTML = pedidos.map(p => {
        let claseTipo = 'card-llevar';
        let etiquetaTipo = 'PARA LLEVAR';
        let clasePill = 'pill-solida-llevar';
        if (p.canal === 'UBER_EATS') {
            claseTipo = 'card-app';
            etiquetaTipo = 'UBER EATS';
            clasePill = 'pill-solida-app';
        } else if (p.canal === 'DIDI_FOOD') {
            claseTipo = 'card-domicilio';
            etiquetaTipo = 'DIDI FOOD';
            clasePill = 'pill-solida-domicilio';
        } else if (p.tipo === 'DOMICILIO') {
            claseTipo = 'card-domicilio';
            etiquetaTipo = 'DOMICILIO';
            clasePill = 'pill-solida-domicilio';
        }
        const nombreLimpio = String(p.destino || '')
                .replace(/^Para llevar\s*[:·-]?\s*/i, '')
                .replace(/^A domicilio\s*[:·-]?\s*/i, '')
                .trim() || p.destino || ('Folio ' + p.folio);
        const estadoBadge = p.estado === 'POR_COBRAR'
                ? '<span class="pill amber">Por cobrar</span>'
                : '<span class="pill">Abierto</span>';
        const badgeCocina = badgeParrillaHtml(p);
        return '<button class="recent-card ' + claseTipo + '" onclick="abrirPedido(' + p.idPedido + ')">'
                + '<div class="recent-card-top">'
                + '<span class="pill-solida ' + clasePill + '">' + etiquetaTipo + '</span>'
                + estadoBadge
                + '</div>'
                + '<strong class="recent-cliente">' + escapar(nombreLimpio) + '</strong>'
                + (badgeCocina ? '<div class="recent-parrilla">' + badgeCocina + '</div>' : '')
                + '<div class="recent-card-bottom">'
                + '<p>Folio ' + escapar(p.folio) + ' · ' + escapar(p.hora) + '</p>'
                + '<b class="recent-total">' + dinero(p.total) + '</b>'
                + '</div>'
                + '</button>';
    }).join('');
}

/**
 * Libre: abre la toma de pedido para esa mesa.
 * Ocupada: la toma de pedido carga el pedido activo de la mesa.
 */
function seleccionarMesa(idMesa) {
    const mesa = mesasActuales.find(m => m.idMesa === idMesa);
    // Una mesa unida no tiene cuenta propia: se ofrece ir a la principal o separarla
    if (mesa && mesa.juntoAMesa) {
        abrirModal('<div class="modal-basic"><h2>MESA ' + mesa.numero + '</h2>'
                + '<p>Esta mesa está junto a la <strong>mesa ' + mesa.juntoAMesa + '</strong>. La cuenta está en esa mesa.</p>'
                + '<button class="btn primary full" onclick="window.location.href=\'tomarPedido.jsp?mesa=' + mesa.idMesaPrincipal + '\'">VER CUENTA DE LA MESA ' + mesa.juntoAMesa + '</button>'
                + '<button class="btn secondary full" id="btnSepararMesa" onclick="separarMesa(' + mesa.idMesa + ', this)">SEPARAR MESA ' + mesa.numero + '</button>'
                + '<button class="btn secondary full" onclick="cerrarModal()">REGRESAR</button></div>');
        return;
    }
    window.location.href = 'tomarPedido.jsp?mesa=' + idMesa;
}

// Despega una mesa de su grupo; queda libre y las cuentas siguen en la principal
async function separarMesa(idMesa, btn) {
    if (separandoMesa) return;
    separandoMesa = true;
    const boton = btn || document.getElementById('btnSepararMesa');
    if (boton) {
        boton.disabled = true;
        boton.textContent = 'SEPARANDO...';
    }
    try {
        const mesas = await api('api/mesas/' + idMesa + '/separar', 'POST', {});
        cerrarModal();
        ultimaFirmaMesas = JSON.stringify(mesas);
        dibujarMesas(mesas);
        mostrarAviso('La mesa quedó libre');
    } catch (e) {
        mostrarAviso(e.message, true);
        if (boton) {
            boton.disabled = false;
            boton.textContent = 'SEPARAR MESA';
        }
    } finally {
        separandoMesa = false;
    }
}

// Abre la toma de pedido de un pedido que ya existe
function abrirPedido(idPedido) {
    window.location.href = 'tomarPedido.jsp?pedido=' + idPedido;
}

/**
 * Para llevar va directo a la toma de pedido; a domicilio primero pide
 * los datos de entrega.
 */
function nuevoPedido(tipo) {
    if (tipo === 'DOMICILIO') {
        window.location.href = 'datosEntrega.jsp';
    } else {
        window.location.href = 'tomarPedido.jsp?tipo=LLEVAR';
    }
}

cargarMesas(false);
setInterval(() => cargarMesas(true), intervaloRefresco);
