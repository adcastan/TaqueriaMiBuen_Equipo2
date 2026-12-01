/*
 * cobro.js - Script de cobro.jsp (secuencia Cobrar pedido, CU-05).
 * Pide a CobroServlet la caja abierta y los pedidos por cobrar,
 * abre la caja si hace falta y registra el pago de un pedido.
 * Metodos: efectivo (con cambio), tarjeta y transferencia. Los pedidos de
 * DiDi Food y Uber Eats ya vienen pagados en la app: solo se confirman y el
 * servidor los registra como PLATAFORMA, sin pasar por la caja.
 * Pago mixto, dividir la cuenta, descuentos y cortesias los agrega el
 * siguiente equipo (ya estan en la base de datos).
 * Equipo 2
 */

const parametrosCobro = new URLSearchParams(window.location.search);
let caja = null;            // caja abierta o null
let pendientes = [];        // pedidos en POR_COBRAR
let pedidoCobro = null;     // pedido que se esta cobrando
let metodoElegido = 'EFECTIVO';

/**
 * GET /api/cobros y dibuja la caja y la lista de pedidos.
 */
async function cargarCobro() {
    try {
        const datos = await api('api/cobros');
        caja = datos.caja;
        pendientes = datos.pendientes;
        dibujarCaja();
        dibujarPendientes();
    } catch (e) {
        mostrarAviso(e.message, true);
    }
}

// ---------- Caja ----------

// Pinta el cuadro de la caja: quien la abrio, con cuanto y lo cobrado hasta ahorita
function dibujarCaja() {
    const resumen = document.getElementById('resumenCaja');
    const estado = document.getElementById('estadoCaja');
    if (!caja) {
        estado.textContent = 'Caja cerrada';
        estado.className = 'pill red';
        resumen.innerHTML = '<div class="section-heading"><h2>Abrir caja</h2><small>Antes de cobrar se abre la caja con el fondo inicial</small></div>'
                + '<div class="form-grid">'
                + '<div class="field"><label for="montoInicial">Monto inicial en efectivo</label>'
                + '<input id="montoInicial" type="number" min="0" step="0.50" value="500"></div>'
                + '</div>'
                + '<button class="btn primary" onclick="abrirCaja()">ABRIR CAJA</button>';
        return;
    }
    estado.textContent = 'Caja abierta';
    estado.className = 'pill green';
    resumen.innerHTML = '<div class="section-heading"><h2>Caja ' + caja.idCaja + '</h2>'
            + '<small>Abierta por ' + escapar(caja.abiertaPor) + ' a las ' + escapar(caja.hora) + '</small></div>'
            + '<div class="mini-stats">'
            + '<div class="mini-stat"><span>Fondo inicial</span><strong>' + dinero(caja.montoInicial) + '</strong></div>'
            + '<div class="mini-stat"><span>Cobrado en efectivo</span><strong>' + dinero(caja.cobradoEfectivo) + '</strong></div>'
            + '<div class="mini-stat"><span>Cobrado con tarjeta</span><strong>' + dinero(caja.cobradoTarjeta) + '</strong></div>'
            + '<div class="mini-stat"><span>Cobrado por transferencia</span><strong>' + dinero(caja.cobradoTransferencia) + '</strong></div>'
            + '</div>';
}

/**
 * POST /api/cobros/caja con el monto inicial.
 */
async function abrirCaja() {
    const monto = Number(document.getElementById('montoInicial').value);
    try {
        await api('api/cobros/caja', 'POST', { montoInicial: monto });
    } catch (e) {
        mostrarAviso(e.message, true);
        return;
    }
    mostrarAviso('Caja abierta');
    await cargarCobro();
}

// ---------- Pedidos por cobrar ----------

// Pinta la lista de pedidos que esperan su cobro
function dibujarPendientes() {
    document.getElementById('totalPendientes').textContent = pendientes.length + ' por cobrar';
    const contenedor = document.getElementById('pendientes');
    if (pendientes.length === 0) {
        contenedor.innerHTML = '<div class="empty"><strong>Sin pedidos por cobrar</strong>'
                + 'Cuando un mesero solicite la cuenta el pedido aparecera aqui.</div>';
        return;
    }
    contenedor.innerHTML = pendientes.map(p =>
        '<article class="delivery-order">'
        + '<div class="delivery-order-top"><strong>' + escapar(p.destino) + '</strong>'
        + '<span class="folio-chip">' + escapar(p.folio) + '</span></div>'
        + '<p class="muted">Abierto a las ' + escapar(p.hora) + ' - ' + cobrables(p).length + ' productos</p>'
        + '<h3>' + dinero(p.total) + '</h3>'
        // Los de app no necesitan caja abierta porque no entra dinero
        + '<button class="btn primary full" onclick="abrirCobro(' + p.idPedido + ')" ' + (caja || p.esDeApp ? '' : 'disabled') + '>'
        + (p.esDeApp ? 'CONFIRMAR APP' : 'COBRAR') + '</button>'
        + '</article>'
    ).join('');
}

// ---------- Ventana de cobro ----------

// Abre la ventana de cobro del pedido que eligio el cajero
function abrirCobro(idPedido) {
    pedidoCobro = pendientes.find(p => p.idPedido === idPedido);
    if (!pedidoCobro) {
        mostrarAviso('Ese pedido ya no esta por cobrar', true);
        return;
    }
    // Sin caja solo se pueden confirmar los pedidos de app
    if (!caja && !pedidoCobro.esDeApp) {
        mostrarAviso('Abre la caja antes de cobrar', true);
        return;
    }
    metodoElegido = 'EFECTIVO';
    dibujarVentanaCobro();
}

// Renglones que se cobran. El servidor ya no manda los cancelados, pero se deja el filtro por si acaso
function cobrables(p) {
    return p.detalles.filter(d => d.estado !== 'CANCELADO');
}

// Texto del renglon en el ticket; las cortesias se marcan para que se vea por que van en $0
function lineaTicket(d) {
    const nombre = d.cantidad + 'x ' + escapar(d.producto) + (d.cortesia ? ' (cortesia)' : '');
    return '<div class="receipt-line"><span>' + nombre + '</span><span>' + dinero(d.importe) + '</span></div>';
}

// Pinta la ventana de cobro con el total, el metodo y el cambio
function dibujarVentanaCobro() {
    const p = pedidoCobro;
    // Lo cancelado no se cobra, asi que tampoco sale en el ticket
    const lineas = cobrables(p).map(lineaTicket).join('');
    const envio = p.costoEnvio
            ? '<div class="receipt-line"><span>Envio</span><span>' + dinero(p.costoEnvio) + '</span></div>' : '';
    // Pedido de app: ya se pago en DiDi o Uber, no se elige metodo ni se recibe dinero
    if (p.esDeApp) {
        abrirModal(
            '<div class="modal-basic"><h2>Confirmar pedido de app - ' + escapar(p.destino) + '</h2>'
            + '<p class="muted">Folio ' + escapar(p.folio) + '</p>' + lineas + envio
            + '<div class="receipt-line receipt-total"><strong>TOTAL</strong><strong>' + dinero(p.total) + '</strong></div>'
            + '<p class="muted">El cliente ya pago en la app. No entra dinero a la caja.</p>'
            + '<button class="btn primary full" id="botonCobrar" onclick="cobrarPedido()">CONFIRMAR PAGO EN APP</button>'
            + '<button class="btn secondary full" onclick="cerrarModal()">REGRESAR</button></div>');
        return;
    }
    const campoEfectivo = metodoElegido === 'EFECTIVO'
            ? '<div class="field"><label for="montoRecibido">Efectivo recibido</label>'
              + '<input id="montoRecibido" type="number" min="0" step="0.50" value="' + Number(p.total).toFixed(2) + '" oninput="calcularCambio()"></div>'
              + '<div class="receipt-line receipt-total"><strong>CAMBIO</strong><strong id="cambio">$0.00</strong></div>'
            : '<p class="muted">Con ' + metodoElegido.toLowerCase() + ' se cobra el total exacto.</p>';

    abrirModal(
        '<div class="modal-basic"><h2>Cobrar - ' + escapar(p.destino) + '</h2>'
        + '<p class="muted">Folio ' + escapar(p.folio) + '</p>' + lineas + envio
        + '<div class="receipt-line receipt-total"><strong>TOTAL</strong><strong>' + dinero(p.total) + '</strong></div>'
        + '<div class="metodos-pago">'
        + '<button class="category-tab ' + (metodoElegido === 'EFECTIVO' ? 'active' : '') + '" onclick="elegirMetodo(\'EFECTIVO\')">EFECTIVO</button>'
        + '<button class="category-tab ' + (metodoElegido === 'TARJETA' ? 'active' : '') + '" onclick="elegirMetodo(\'TARJETA\')">TARJETA</button>'
        + '<button class="category-tab ' + (metodoElegido === 'TRANSFERENCIA' ? 'active' : '') + '" onclick="elegirMetodo(\'TRANSFERENCIA\')">TRANSFERENCIA</button>'
        + '</div>'
        + campoEfectivo
        + '<button class="btn primary full" id="botonCobrar" onclick="cobrarPedido()">CONFIRMAR COBRO</button>'
        + '<button class="btn secondary full" onclick="cerrarModal()">REGRESAR</button></div>');
    if (metodoElegido === 'EFECTIVO') {
        calcularCambio();
    }
}

// Cambia entre efectivo, tarjeta y transferencia y vuelve a pintar la ventana
function elegirMetodo(metodo) {
    metodoElegido = metodo;
    dibujarVentanaCobro();
}

// Muestra el cambio mientras se escribe lo recibido
function calcularCambio() {
    const recibido = Number(document.getElementById('montoRecibido').value) || 0;
    const cambio = recibido - Number(pedidoCobro.total);
    document.getElementById('cambio').textContent = cambio >= 0 ? dinero(cambio) : 'Falta ' + dinero(-cambio);
    document.getElementById('botonCobrar').disabled = cambio < 0;
}

/**
 * POST /api/cobros/{idPedido} con el metodo y lo recibido.
 * Si sale bien muestra el ticket de pago.
 */
async function cobrarPedido() {
    const campo = document.getElementById('montoRecibido');
    const recibido = campo ? Number(campo.value) : Number(pedidoCobro.total);
    let resultado;
    try {
        resultado = await api('api/cobros/' + pedidoCobro.idPedido, 'POST', {
            metodo: metodoElegido,
            montoRecibido: recibido
        });
    } catch (e) {
        mostrarAviso(e.message, true);
        return;
    }
    mostrarTicketPago(resultado);
    await cargarCobro();
}

// Despues de cobrar muestra el ticket con lo pagado y el cambio
function mostrarTicketPago(resultado) {
    const p = pedidoCobro;
    const fechaHora = new Date().toLocaleString('es-MX');
    const cajero = document.body.dataset.usuario || 'Caja';
    // Lo cancelado no se cobra, asi que tampoco sale en el ticket
    const items = cobrables(p);
    const lineas = items.map(lineaTicket).join('');
    const envio = p.costoEnvio
            ? '<div class="receipt-line"><span>Envio</span><span>' + dinero(p.costoEnvio) + '</span></div>' : '';
    // En el ticket se dice "Pago en app" en lugar de "Pago con plataforma"
    const textoMetodo = resultado.metodo === 'PLATAFORMA' ? 'Pago en app' : 'Pago con ' + resultado.metodo.toLowerCase();

    // Arma el formato oficial de ticket termico (80 mm) separado de la interfaz web
    const filasTicket = items.map(d => {
        const cant = Number(d.cantidad);
        const nombre = escapar(d.producto) + (d.cortesia ? ' (CORTESIA)' : '');
        return '<tr><td>' + cant + '</td><td>' + nombre + '</td><td class="num">' + dinero(d.importe) + '</td></tr>';
    }).join('');
    const filaEnvio = p.costoEnvio
            ? '<tr><td>1</td><td>Costo de envío</td><td class="num">' + dinero(p.costoEnvio) + '</td></tr>' : '';
    const contTicket = document.getElementById('ticketImpresion');
    if (contTicket) {
        contTicket.innerHTML =
                '<div class="tk-cabeza">'
                + '  <img src="assets/logo-mi-buen.png" alt="Taquería Mi Buen" width="48" height="48">'
                + '  <h2>TAQUERÍA MI BUEN</h2>'
                + '  <p>Col. Campanario · Cd. Obregón, Son.</p>'
                + '  <p class="tk-sub">COMPROBANTE DE CONSUMO</p>'
                + '</div>'
                + '<div class="tk-sep"></div>'
                + '<div class="tk-meta">'
                + '  <div><span>Folio:</span><strong>' + escapar(resultado.folio) + '</strong></div>'
                + '  <div><span>Fecha:</span><span>' + escapar(fechaHora) + '</span></div>'
                + '  <div><span>Pedido:</span><span>' + escapar(p.destino) + '</span></div>'
                + '  <div><span>Atendió:</span><span>' + escapar(cajero) + '</span></div>'
                + '</div>'
                + '<div class="tk-sep"></div>'
                + '<table class="tk-tabla"><thead><tr><th>Cant</th><th>Concepto</th><th class="num">Importe</th></tr></thead>'
                + '<tbody>' + filasTicket + filaEnvio + '</tbody></table>'
                + '<div class="tk-sep"></div>'
                + '<div class="tk-totales">'
                + '  <div class="tk-total-mayor"><span>TOTAL</span><strong>' + dinero(resultado.total) + '</strong></div>'
                + '  <div><span>' + escapar(textoMetodo) + '</span><span>' + dinero(resultado.montoRecibido) + '</span></div>'
                + '  <div><span>Cambio</span><span>' + dinero(resultado.cambio) + '</span></div>'
                + '</div>'
                + '<div class="tk-sep"></div>'
                + '<div class="tk-pie"><p>¡Gracias por su visita!</p><small>Este comprobante no es factura fiscal</small></div>';
    }

    abrirModal(
        '<div class="modal-basic"><h2>Ticket de pago - ' + escapar(p.destino) + '</h2>'
        + '<p class="muted">Folio ' + escapar(resultado.folio) + ' - ' + fechaHora + '</p>'
        + lineas + envio
        + '<div class="receipt-line receipt-total"><strong>TOTAL</strong><strong>' + dinero(resultado.total) + '</strong></div>'
        + '<div class="receipt-line"><span>' + escapar(textoMetodo) + '</span><span>' + dinero(resultado.montoRecibido) + '</span></div>'
        + '<div class="receipt-line"><span>Cambio</span><span>' + dinero(resultado.cambio) + '</span></div>'
        + '<p class="muted">Gracias por su visita</p>'
        + '<button class="btn primary full" onclick="window.print()">IMPRIMIR TICKET</button>'
        + '<button class="btn secondary full" onclick="cerrarModal()">SIGUIENTE COBRO</button></div>');
    mostrarAviso('Pedido ' + resultado.folio + ' pagado');
}

// ---------- Inicio ----------

// Arranque de la pantalla: carga la caja y los pendientes
async function iniciar() {
    await cargarCobro();
    // cobro.jsp?pedido=8 abre directo la ventana de ese pedido
    const idPedido = Number(parametrosCobro.get('pedido'));
    if (idPedido && pendientes.some(p => p.idPedido === idPedido)) {
        abrirCobro(idPedido);
    }
}

iniciar();
