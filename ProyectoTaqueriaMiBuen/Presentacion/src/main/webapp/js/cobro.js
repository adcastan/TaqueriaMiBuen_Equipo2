/*
 * cobro.js - Script de cobro.jsp.
 * Pide a CobroServlet la caja abierta, los pedidos por cobrar y las cuentas abiertas,
 * abre la caja si hace falta, permite cerrar y cobrar o reabrir cuentas y registra pagos.
 * Métodos: efectivo (con cambio), tarjeta y transferencia. Los pedidos de
 * DiDi Food y Uber Eats ya vienen pagados en la app: solo se confirman y el
 * servidor los registra como PLATAFORMA, sin pasar por la caja.
 * Taquería Mi Buen · Punto de Venta
 */

const INTERVALO_COBRO = 3000;
const NOMBRES_CANAL_COBRO = {
    MESA: '',
    MOSTRADOR: 'Mostrador',
    TELEFONO: 'Teléfono',
    WHATSAPP: 'WhatsApp',
    DIDI_FOOD: 'DiDi Food',
    UBER_EATS: 'Uber Eats'
};

const parametrosCobro = new URLSearchParams(window.location.search);
let pedidoPendienteUrl = Number(parametrosCobro.get('pedido')) || 0;
let caja = null;            // caja abierta o null
let pendientes = [];        // pedidos en POR_COBRAR
let abiertos = [];          // pedidos en ABIERTO (sin pedir cuenta)
let filtroAbiertos = '';
let pedidoCobro = null;     // pedido que se está cobrando
let metodoElegido = 'EFECTIVO';
let cargandoCobro = false;
let conectadoCobro = true;
let cobrando = false;
let abriendoCaja = false;
let cerrandoCaja = false;
let mutandoCuenta = false;
let ultimaFirmaPendientes = null;
let ultimaFirmaAbiertos = null;
let ultimoTicket = null;    // { folio, htmlImpresion }

/**
 * GET /api/cobros y dibuja la caja, los pedidos por cobrar y las cuentas abiertas.
 */
async function cargarCobro(esRefresco = false) {
    if (cargandoCobro) {
        return;
    }
    if (esRefresco && (document.hidden || document.querySelector('#modal-root .modal-backdrop'))) {
        return;
    }
    cargandoCobro = true;
    try {
        const datos = await api('api/cobros');
        const cajaCambio = JSON.stringify(caja) !== JSON.stringify(datos.caja || null);
        caja = datos.caja || null;
        pendientes = datos.pendientes || [];
        abiertos = datos.abiertos || [];
        conectadoCobro = true;

        if (!esRefresco || cajaCambio || !caja) {
            dibujarCaja();
        }
        const firmaPend = JSON.stringify({ cajaAbierta: Boolean(caja), pendientes: pendientes });
        if (!esRefresco || firmaPend !== ultimaFirmaPendientes) {
            ultimaFirmaPendientes = firmaPend;
            dibujarPendientes();
        }
        const firmaAb = JSON.stringify({ cajaAbierta: Boolean(caja), abiertos: abiertos });
        if (!esRefresco || firmaAb !== ultimaFirmaAbiertos) {
            ultimaFirmaAbiertos = firmaAb;
            dibujarAbiertos();
        }
    } catch (e) {
        if (!esRefresco || conectadoCobro) {
            mostrarAviso(e.message, true);
        }
        conectadoCobro = false;
    } finally {
        cargandoCobro = false;
    }
}

// ---------- Caja ----------

function textoCobros(n, pluralSufijo = '') {
    const num = Number(n || 0);
    if (pluralSufijo) {
        return num === 1 ? ('1 cobro ' + pluralSufijo.replace(/es$/, '')) : (num + ' cobros ' + pluralSufijo);
    }
    return num === 1 ? '1 cobro' : (num + ' cobros');
}

function datosCajaNormalizados(c) {
    if (!c) return null;
    const fondo = Number(c.montoInicial || 0);
    const ef = Number(c.cobradoEfectivo || 0);
    const tar = Number(c.cobradoTarjeta || 0);
    const tr = Number(c.cobradoTransferencia || 0);
    const conteoEf = Number(c.conteoEfectivo || 0);
    const conteoTar = Number(c.conteoTarjeta || 0);
    const conteoTr = Number(c.conteoTransferencia || 0);
    const totalCobros = c.totalCobros != null ? Number(c.totalCobros || 0) : (conteoEf + conteoTar + conteoTr);
    const efectivoEsperado = c.efectivoEsperado != null ? Number(c.efectivoEsperado || 0) : (fondo + ef);
    const ventasTurno = c.ventasTurno != null ? Number(c.ventasTurno || 0) : (ef + tar + tr);
    return {
        idCaja: c.idCaja,
        abiertaPor: c.abiertaPor || '',
        hora: c.hora || '',
        fondo,
        ef,
        tar,
        tr,
        conteoEf,
        conteoTar,
        conteoTr,
        totalCobros,
        efectivoEsperado,
        ventasTurno
    };
}

function ponerFondoInicial(monto) {
    const campo = document.getElementById('montoInicial');
    if (campo) {
        campo.value = monto;
    }
    marcarChipFondoActivo();
}

function marcarChipFondoActivo() {
    const campo = document.getElementById('montoInicial');
    const actual = campo ? Number(campo.value) : NaN;
    document.querySelectorAll('[data-fondo-rapido]').forEach(btn => {
        btn.classList.toggle('on', !isNaN(actual) && actual === Number(btn.dataset.fondoRapido));
    });
}

// Pinta el cuadro de la caja: apertura amigable cuando está cerrada, o KPIs con conteos exactos cuando está abierta
function dibujarCaja() {
    const resumen = document.getElementById('resumenCaja');
    const estado = document.getElementById('estadoCaja');
    const btnCerrar = document.getElementById('btnCerrarCaja');
    if (btnCerrar) {
        btnCerrar.hidden = !caja;
    }
    if (!caja) {
        estado.textContent = 'Caja cerrada';
        estado.className = 'pill red';
        // Si ya está dibujado el formulario de abrir caja, no borrar lo que escribe el cajero
        if (document.getElementById('montoInicial')) {
            return;
        }
        resumen.innerHTML =
                '<div class="apertura-caja-card">'
                + '<div class="section-heading">'
                + '  <h2>Abrir turno de caja</h2>'
                + '  <small class="muted">Captura el fondo inicial en efectivo en el cajón para comenzar a cobrar</small>'
                + '</div>'
                + '<div class="apertura-caja-body">'
                + '  <div class="field apertura-campo">'
                + '    <label for="montoInicial">Fondo inicial en efectivo ($)</label>'
                + '    <input id="montoInicial" type="number" inputmode="decimal" min="0" step="0.50" value="500" onfocus="this.select()" oninput="marcarChipFondoActivo()">'
                + '    <div class="billetes-rapidos" aria-label="Fondos rápidos">'
                + '      <button type="button" class="chip compact-chip" data-fondo-rapido="300" onclick="ponerFondoInicial(300)">$300</button>'
                + '      <button type="button" class="chip compact-chip on" data-fondo-rapido="500" onclick="ponerFondoInicial(500)">$500</button>'
                + '      <button type="button" class="chip compact-chip" data-fondo-rapido="1000" onclick="ponerFondoInicial(1000)">$1,000</button>'
                + '    </div>'
                + '  </div>'
                + '  <button class="btn primary apertura-btn" id="btnAbrirCaja" type="button" onclick="abrirCaja()">ABRIR CAJA</button>'
                + '</div>'
                + '</div>';
        return;
    }
    estado.textContent = 'Caja abierta';
    estado.className = 'pill green';
    const d = datosCajaNormalizados(caja);
    resumen.innerHTML = '<div class="section-heading section-heading-caja">'
            + '<div><h2>Caja ' + d.idCaja + '</h2>'
            + '<small class="muted">Abierta por ' + escapar(d.abiertaPor) + (d.hora ? ' a las ' + escapar(d.hora) : '') + '</small></div>'
            + '</div>'
            + '<div class="mini-stats">'
            + '<div class="mini-stat"><span>Fondo inicial</span><strong>' + dinero(d.fondo) + '</strong><small>' + (d.hora ? 'Abierta a las ' + escapar(d.hora) : 'Fondo de arranque') + '</small></div>'
            + '<div class="mini-stat"><span>Efectivo</span><strong>' + dinero(d.ef) + '</strong><small>' + textoCobros(d.conteoEf) + '</small></div>'
            + '<div class="mini-stat"><span>Tarjeta</span><strong>' + dinero(d.tar) + '</strong><small>' + textoCobros(d.conteoTar) + '</small></div>'
            + '<div class="mini-stat"><span>Transferencia</span><strong>' + dinero(d.tr) + '</strong><small>' + textoCobros(d.conteoTr) + '</small></div>'
            + '<div class="mini-stat mini-stat-destacado"><span>Efectivo en cajón</span><strong>' + dinero(d.efectivoEsperado) + '</strong><small>Fondo + efectivo</small></div>'
            + '<div class="mini-stat mini-stat-ventas"><span>Ventas del turno</span><strong>' + dinero(d.ventasTurno) + '</strong><small>' + textoCobros(d.totalCobros, 'totales') + '</small></div>'
            + '</div>';
}

// ---------- Cierre de caja / Corte de turno ----------

function abrirModalCerrarCaja() {
    if (!caja) {
        mostrarAviso('La caja ya está cerrada', true);
        return;
    }
    const d = datosCajaNormalizados(caja);
    const numPend = pendientes.length;
    const numAb = abiertos.length;
    let avisoPendientes = '';
    if (numPend > 0 || numAb > 0) {
        const partes = [];
        if (numPend > 0) partes.push(numPend + (numPend === 1 ? ' pedido por cobrar' : ' pedidos por cobrar'));
        if (numAb > 0) partes.push(numAb + (numAb === 1 ? ' cuenta abierta' : ' cuentas abiertas'));
        avisoPendientes = '<div class="warning-bar">Atención: aún hay <strong>' + escapar(partes.join(' y ')) + '</strong>. Puedes continuar con el corte o regresar para cobrarlos primero.</div>';
    }

    abrirModal(
            '<div class="modal-basic modal-corte">'
            + '<h2>Corte y cierre de caja · Caja ' + d.idCaja + '</h2>'
            + '<p class="muted">Abierta por ' + escapar(d.abiertaPor) + (d.hora ? ' a las ' + escapar(d.hora) : '') + '</p>'
            + avisoPendientes
            + '<div class="corte-resumen-lista">'
            + '  <div class="receipt-line"><span>Fondo inicial</span><strong>' + dinero(d.fondo) + '</strong></div>'
            + '  <div class="receipt-line"><span>Cobrado en efectivo (' + textoCobros(d.conteoEf) + ')</span><strong>' + dinero(d.ef) + '</strong></div>'
            + '  <div class="receipt-line"><span>Cobrado con tarjeta (' + textoCobros(d.conteoTar) + ')</span><strong>' + dinero(d.tar) + '</strong></div>'
            + '  <div class="receipt-line"><span>Cobrado por transferencia (' + textoCobros(d.conteoTr) + ')</span><strong>' + dinero(d.tr) + '</strong></div>'
            + '  <div class="receipt-line corte-linea-ventas"><span>Ventas del turno (' + textoCobros(d.totalCobros, 'totales') + ')</span><strong>' + dinero(d.ventasTurno) + '</strong></div>'
            + '  <div class="receipt-line corte-esperado"><strong>Efectivo esperado en cajón</strong><strong>' + dinero(d.efectivoEsperado) + '</strong></div>'
            + '</div>'
            + '<div class="field">'
            + '  <label for="efectivoContado">Efectivo contado físicamente ($)</label>'
            + '  <div class="nombre-rapido-row">'
            + '    <input id="efectivoContado" type="number" inputmode="decimal" min="0" step="0.50" value="" placeholder="Cuenta el efectivo del cajón..." onfocus="this.select()" oninput="actualizarDiferenciaCorte(' + d.efectivoEsperado.toFixed(2) + ')">'
            + '    <button type="button" class="btn secondary compact" onclick="ponerEfectivoContadoExacto(' + d.efectivoEsperado.toFixed(2) + ')">Exacto (' + dinero(d.efectivoEsperado) + ')</button>'
            + '  </div>'
            + '</div>'
            + '<div id="resultadoDiferenciaCorte" class="corte-diferencia corte-dif-neutro">Ingresa el efectivo contado para calcular la diferencia.</div>'
            + '<button class="btn danger full" id="btnConfirmarCorte" type="button" onclick="ejecutarCerrarCaja()" disabled>CONFIRMAR CORTE Y CERRAR CAJA</button>'
            + '<button class="btn secondary full" type="button" onclick="cerrarModal()">REGRESAR</button>'
            + '</div>');

    const campo = document.getElementById('efectivoContado');
    if (campo) campo.focus();
}

function ponerEfectivoContadoExacto(esperado) {
    const campo = document.getElementById('efectivoContado');
    if (!campo) return;
    campo.value = Number(esperado).toFixed(2);
    actualizarDiferenciaCorte(esperado);
}

function actualizarDiferenciaCorte(esperado) {
    const campo = document.getElementById('efectivoContado');
    const box = document.getElementById('resultadoDiferenciaCorte');
    const btn = document.getElementById('btnConfirmarCorte');
    if (!campo || !box || !btn) return;

    const texto = campo.value.trim();
    const contado = Number(texto);
    if (texto === '' || isNaN(contado) || contado < 0) {
        box.className = 'corte-diferencia corte-dif-neutro';
        box.textContent = 'Ingresa un monto válido ($0 o más) para calcular la diferencia.';
        btn.disabled = true;
        return;
    }

    btn.disabled = false;
    const dif = Math.round((contado - Number(esperado || 0)) * 100) / 100;
    if (Math.abs(dif) < 0.005) {
        box.className = 'corte-diferencia corte-dif-exacto';
        box.textContent = '✓ Cuadra exacto ($0.00 de diferencia)';
    } else if (dif > 0) {
        box.className = 'corte-diferencia corte-dif-sobra';
        box.textContent = 'Sobra ' + dinero(dif) + ' en cajón';
    } else {
        box.className = 'corte-diferencia corte-dif-falta';
        box.textContent = 'Falta ' + dinero(Math.abs(dif)) + ' en cajón';
    }
}

async function ejecutarCerrarCaja() {
    if (cerrandoCaja) return;
    const campo = document.getElementById('efectivoContado');
    const texto = campo ? campo.value.trim() : '';
    const efectivoContado = Number(texto);
    if (texto === '' || isNaN(efectivoContado) || efectivoContado < 0) {
        mostrarAviso('Captura el efectivo contado físicamente', true);
        if (campo) campo.focus();
        return;
    }

    cerrandoCaja = true;
    const btn = document.getElementById('btnConfirmarCorte');
    if (btn) {
        btn.disabled = true;
        btn.textContent = 'CERRANDO CAJA...';
    }
    let corte;
    try {
        corte = await api('api/cobros/caja/cerrar', 'POST', { efectivoContado: efectivoContado });
    } catch (e) {
        mostrarAviso(e.message, true);
        cerrandoCaja = false;
        if (btn) {
            btn.disabled = false;
            btn.textContent = 'CONFIRMAR CORTE Y CERRAR CAJA';
        }
        return;
    }
    cerrandoCaja = false;
    mostrarResumenCorteFinal(corte || {});
    await cargarCobro(false);
}

function mostrarResumenCorteFinal(c) {
    const idCorte = c.idCorte || '';
    const idCaja = c.idCaja || '';
    const abiertaPor = c.abiertaPor || '';
    const cerradaPor = c.cerradaPor || (document.body.dataset.usuario || 'Caja');
    const fechaApertura = c.fechaApertura || '';
    const fechaCierre = c.fechaCierre || new Date().toLocaleString('es-MX');
    const montoInicial = Number(c.montoInicial || 0);
    const totalEf = Number(c.totalEfectivo != null ? c.totalEfectivo : (c.cobradoEfectivo || 0));
    const totalTar = Number(c.totalTarjeta != null ? c.totalTarjeta : (c.cobradoTarjeta || 0));
    const totalTr = Number(c.totalTransferencia != null ? c.totalTransferencia : (c.cobradoTransferencia || 0));
    const totalVentas = Number(c.totalVentas != null ? c.totalVentas : (totalEf + totalTar + totalTr));
    const efEsperado = Number(c.efectivoEsperado != null ? c.efectivoEsperado : (montoInicial + totalEf));
    const efContado = Number(c.efectivoContado || 0);
    const dif = Number(c.diferencia != null ? c.diferencia : (efContado - efEsperado));
    const cEf = Number(c.conteoEfectivo || 0);
    const cTar = Number(c.conteoTarjeta || 0);
    const cTr = Number(c.conteoTransferencia || 0);
    const totalCobros = c.totalCobros != null ? Number(c.totalCobros || 0) : (cEf + cTar + cTr);

    let claseDif = 'corte-dif-exacto';
    let textoDif = '✓ Cuadra exacto ($0.00)';
    let textoDifTk = 'CUADRA EXACTO ($0.00)';
    if (dif > 0.005) {
        claseDif = 'corte-dif-sobra';
        textoDif = 'Sobra ' + dinero(dif);
        textoDifTk = 'SOBRA +' + dinero(dif);
    } else if (dif < -0.005) {
        claseDif = 'corte-dif-falta';
        textoDif = 'Falta ' + dinero(Math.abs(dif));
        textoDifTk = 'FALTA -' + dinero(Math.abs(dif));
    }

    const htmlImpresion =
            '<div class="tk-cabeza">'
            + '  <img src="assets/logo-mi-buen.png" alt="Taquería Mi Buen" width="48" height="48">'
            + '  <h2>TAQUERÍA MI BUEN</h2>'
            + '  <p>Col. Campanario · Cd. Obregón, Son.</p>'
            + '  <p class="tk-sub">CORTE DE CAJA' + (idCorte ? ' #' + escapar(idCorte) : '') + '</p>'
            + '</div>'
            + '<div class="tk-sep"></div>'
            + '<div class="tk-meta">'
            + (idCaja ? '  <div><span>Caja:</span><strong>#' + escapar(idCaja) + '</strong></div>' : '')
            + (abiertaPor ? '  <div><span>Abrió:</span><span>' + escapar(abiertaPor) + '</span></div>' : '')
            + '  <div><span>Cerró:</span><span>' + escapar(cerradaPor) + '</span></div>'
            + (fechaApertura ? '  <div><span>Apertura:</span><span>' + escapar(fechaApertura) + '</span></div>' : '')
            + '  <div><span>Cierre:</span><span>' + escapar(fechaCierre) + '</span></div>'
            + '</div>'
            + '<div class="tk-sep"></div>'
            + '<div class="tk-totales">'
            + '  <div><span>Fondo inicial</span><span>' + dinero(montoInicial) + '</span></div>'
            + '  <div><span>Efectivo (' + cEf + ')</span><span>' + dinero(totalEf) + '</span></div>'
            + '  <div><span>Tarjeta (' + cTar + ')</span><span>' + dinero(totalTar) + '</span></div>'
            + '  <div><span>Transferencia (' + cTr + ')</span><span>' + dinero(totalTr) + '</span></div>'
            + '</div>'
            + '<div class="tk-sep"></div>'
            + '<div class="tk-totales">'
            + '  <div class="tk-total-mayor"><span>VENTAS (' + totalCobros + ')</span><strong>' + dinero(totalVentas) + '</strong></div>'
            + '  <div><span>Efectivo esperado</span><span>' + dinero(efEsperado) + '</span></div>'
            + '  <div><span>Efectivo contado</span><span>' + dinero(efContado) + '</span></div>'
            + '  <div><strong>DIFERENCIA</strong><strong>' + escapar(textoDifTk) + '</strong></div>'
            + '</div>'
            + '<div class="tk-sep"></div>'
            + '<div class="tk-pie"><p>Firma cajero: ___________________</p><small>Corte de turno · Taquería Mi Buen</small></div>';

    const contTicket = document.getElementById('ticketImpresion');
    if (contTicket) {
        contTicket.innerHTML = htmlImpresion;
    }

    ultimoTicket = { folio: 'CORTE-' + (idCorte || idCaja || 'TURNO'), htmlImpresion: htmlImpresion };
    const btnReimprimir = document.getElementById('btnReimprimirTicket');
    if (btnReimprimir) {
        btnReimprimir.hidden = false;
    }

    abrirModal(
            '<div class="modal-basic modal-corte">'
            + '<h2>✓ Corte de caja cerrado' + (idCorte ? ' #' + escapar(idCorte) : '') + '</h2>'
            + '<p class="muted">Cerrada por ' + escapar(cerradaPor) + ' · ' + escapar(fechaCierre) + '</p>'
            + '<div class="corte-diferencia ' + claseDif + '">' + escapar(textoDif) + '</div>'
            + '<div class="corte-resumen-lista">'
            + '  <div class="receipt-line"><span>Fondo inicial</span><strong>' + dinero(montoInicial) + '</strong></div>'
            + '  <div class="receipt-line"><span>Efectivo (' + textoCobros(cEf) + ')</span><strong>' + dinero(totalEf) + '</strong></div>'
            + '  <div class="receipt-line"><span>Tarjeta (' + textoCobros(cTar) + ')</span><strong>' + dinero(totalTar) + '</strong></div>'
            + '  <div class="receipt-line"><span>Transferencia (' + textoCobros(cTr) + ')</span><strong>' + dinero(totalTr) + '</strong></div>'
            + '  <div class="receipt-line corte-linea-ventas"><span>Ventas del turno (' + textoCobros(totalCobros, 'totales') + ')</span><strong>' + dinero(totalVentas) + '</strong></div>'
            + '  <div class="receipt-line"><span>Efectivo esperado</span><strong>' + dinero(efEsperado) + '</strong></div>'
            + '  <div class="receipt-line"><span>Efectivo contado</span><strong>' + dinero(efContado) + '</strong></div>'
            + '</div>'
            + '<button class="btn primary full" type="button" onclick="window.print()">IMPRIMIR CORTE 80 mm</button>'
            + '<button class="btn secondary full" type="button" onclick="cerrarModal()">LISTO (NUEVO TURNO)</button>'
            + '</div>');
    mostrarAvisoExito('Corte de caja cerrado correctamente');
}

function enfocarAbrirCaja() {
    const resumen = document.getElementById('resumenCaja');
    if (resumen) {
        resumen.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    setTimeout(() => {
        const campo = document.getElementById('montoInicial');
        if (campo) {
            campo.focus();
            campo.select();
        }
    }, 250);
}

/**
 * POST /api/cobros/caja con el monto inicial.
 * Si había ?pedido=X en la URL, abre ese cobro automáticamente al terminar.
 */
async function abrirCaja() {
    if (abriendoCaja) return;
    const campo = document.getElementById('montoInicial');
    const texto = campo ? campo.value.trim() : '';
    const monto = Number(texto);
    if (texto === '' || isNaN(monto) || monto < 0) {
        mostrarAviso('Escribe un monto inicial válido ($0 o más)', true);
        if (campo) campo.focus();
        return;
    }
    abriendoCaja = true;
    const btn = document.getElementById('btnAbrirCaja');
    if (btn) {
        btn.disabled = true;
        btn.textContent = 'ABRIENDO...';
    }
    try {
        await api('api/cobros/caja', 'POST', { montoInicial: monto });
        mostrarAviso('Caja abierta');
        await cargarCobro(false);
        if (pedidoPendienteUrl) {
            const idAbrir = pedidoPendienteUrl;
            pedidoPendienteUrl = 0;
            if (pendientes.some(p => p.idPedido === idAbrir)) {
                abrirCobro(idAbrir);
            }
        }
    } catch (e) {
        mostrarAviso(e.message, true);
        if (btn) {
            btn.disabled = false;
            btn.textContent = 'ABRIR CAJA';
        }
    } finally {
        abriendoCaja = false;
    }
}

// ---------- Pedidos por cobrar ----------

function claseCardCobro(p) {
    if (p.canal === 'UBER_EATS') return ' card-app';
    if (p.canal === 'DIDI_FOOD' || p.tipo === 'DOMICILIO') return ' card-domicilio';
    if (p.tipo === 'LLEVAR') return ' card-llevar';
    return '';
}

function badgeCanalCobro(p) {
    if (p.canal === 'UBER_EATS') {
        return '<span class="pill-solida pill-solida-app">UBER EATS</span>';
    }
    if (p.canal === 'DIDI_FOOD') {
        return '<span class="pill-solida pill-solida-domicilio">DIDI FOOD</span>';
    }
    if (p.tipo === 'DOMICILIO') {
        const extra = p.canal && NOMBRES_CANAL_COBRO[p.canal] ? (' · ' + NOMBRES_CANAL_COBRO[p.canal]) : '';
        return '<span class="pill-solida pill-solida-domicilio">DOMICILIO' + escapar(extra.toUpperCase()) + '</span>';
    }
    if (p.tipo === 'LLEVAR') {
        const extra = p.canal && p.canal !== 'MOSTRADOR' && NOMBRES_CANAL_COBRO[p.canal] ? (' · ' + NOMBRES_CANAL_COBRO[p.canal]) : '';
        return '<span class="pill-solida pill-solida-llevar">PARA LLEVAR' + escapar(extra.toUpperCase()) + '</span>';
    }
    return '';
}

// Pinta la lista de pedidos que esperan su cobro
function dibujarPendientes() {
    document.getElementById('totalPendientes').textContent = pendientes.length + ' por cobrar';
    const contenedor = document.getElementById('pendientes');
    if (pendientes.length === 0) {
        contenedor.innerHTML = '<div class="empty"><strong>Sin pedidos por cobrar</strong>'
                + 'Cuando un mesero pida la cuenta el pedido aparecerá aquí.</div>';
        return;
    }
    contenedor.innerHTML = pendientes.map(p => {
        const cant = cobrables(p).length;
        const canalChip = badgeCanalCobro(p);
        let boton;
        if (p.esDeApp) {
            boton = '<button class="btn primary full" onclick="abrirCobro(' + p.idPedido + ')">CONFIRMAR APP</button>';
        } else if (caja) {
            boton = '<button class="btn primary full" onclick="abrirCobro(' + p.idPedido + ')">COBRAR</button>';
        } else {
            boton = '<button class="btn amber full" onclick="enfocarAbrirCaja()">ABRE CAJA PARA COBRAR</button>';
        }
        return '<article class="delivery-order' + claseCardCobro(p) + '">'
                + '<div class="delivery-order-top"><strong>' + escapar(p.destino) + '</strong>'
                + '<span class="folio-chip">' + escapar(p.folio) + '</span></div>'
                + (canalChip ? '<div class="badges-admin">' + canalChip + '</div>' : '')
                + '<p class="muted">Abierto a las ' + escapar(p.hora) + ' · ' + cant + (cant === 1 ? ' producto' : ' productos') + '</p>'
                + '<h3>' + dinero(p.total) + '</h3>'
                + boton
                + '</article>';
    }).join('');
}

// ---------- Cuentas abiertas (sin pedir cuenta) ----------

function filtrarAbiertos(texto) {
    filtroAbiertos = (texto || '').trim().toLowerCase();
    dibujarAbiertos();
}

function dibujarAbiertos() {
    const bloque = document.getElementById('bloqueAbiertos');
    const conteo = document.getElementById('conteoAbiertos');
    const contenedor = document.getElementById('abiertos');
    if (!bloque || !contenedor) return;

    if (abiertos.length === 0) {
        bloque.hidden = true;
        return;
    }
    bloque.hidden = false;

    const filtrados = abiertos.filter(p => {
        if (!filtroAbiertos) return true;
        return String(p.destino || '').toLowerCase().includes(filtroAbiertos)
                || String(p.folio || '').toLowerCase().includes(filtroAbiertos)
                || String(NOMBRES_CANAL_COBRO[p.canal] || '').toLowerCase().includes(filtroAbiertos);
    });

    if (conteo) {
        conteo.textContent = filtrados.length === abiertos.length
                ? abiertos.length + (abiertos.length === 1 ? ' cuenta abierta' : ' cuentas abiertas')
                : filtrados.length + ' de ' + abiertos.length + ' cuentas abiertas';
    }

    if (filtrados.length === 0) {
        contenedor.innerHTML = '<div class="empty">Sin cuentas abiertas que coincidan con la búsqueda.</div>';
        return;
    }

    contenedor.innerHTML = filtrados.map(p => {
        const cant = cobrables(p).length;
        const pendCocina = Number(p.pendientesCocina || 0);
        const canalChip = badgeCanalCobro(p);
        const chipCocina = pendCocina > 0
                ? '<span class="pill amber">' + pendCocina + ' en parrilla</span>'
                : '<span class="pill green">Listo en parrilla</span>';
        const boton = (caja || p.esDeApp)
                ? '<button class="btn secondary full" onclick="iniciarCerrarYCobrar(' + p.idPedido + ')">CERRAR Y COBRAR</button>'
                : '<button class="btn amber full" onclick="enfocarAbrirCaja()">ABRE CAJA PARA COBRAR</button>';
        return '<article class="delivery-order cuenta-abierta-card' + claseCardCobro(p) + '">'
                + '<div class="delivery-order-top"><strong>' + escapar(p.destino) + '</strong>'
                + '<span class="folio-chip">' + escapar(p.folio) + '</span></div>'
                + '<div class="badges-admin">' + canalChip + chipCocina + '</div>'
                + '<p class="muted">Abierto a las ' + escapar(p.hora) + ' · ' + cant + (cant === 1 ? ' producto' : ' productos') + '</p>'
                + '<h3>' + dinero(p.total) + '</h3>'
                + boton
                + '</article>';
    }).join('');
}

function iniciarCerrarYCobrar(idPedido) {
    const p = abiertos.find(x => x.idPedido === idPedido);
    if (!p) {
        mostrarAviso('Esa cuenta ya cambió de estado', true);
        cargarCobro(false);
        return;
    }
    if (!caja && !p.esDeApp) {
        enfocarAbrirCaja();
        mostrarAviso('Abre la caja antes de cobrar', true);
        return;
    }
    const pendCocina = Number(p.pendientesCocina || 0);
    if (pendCocina > 0) {
        const aviso = p.tipo === 'LLEVAR'
                ? 'Faltan ' + pendCocina + (pendCocina === 1 ? ' producto' : ' productos') + ' en parrilla. Seguirán preparándose aunque se cobre ahorita.'
                : 'Aún faltan ' + pendCocina + (pendCocina === 1 ? ' producto' : ' productos') + ' en la parrilla. ¿Seguro que deseas cerrar esta cuenta y pasar a cobrarla?';
        abrirModal('<div class="modal-basic"><h2>Cerrar y cobrar · ' + escapar(p.destino) + '</h2>'
                + '<p class="warning-bar">' + escapar(aviso) + '</p>'
                + '<div class="total-grande"><span>TOTAL</span><strong>' + dinero(p.total) + '</strong></div>'
                + '<button class="btn primary full" onclick="ejecutarCerrarYCobrar(' + p.idPedido + ', this)">SÍ, CERRAR Y COBRAR</button>'
                + '<button class="btn secondary full" onclick="cerrarModal()">REGRESAR</button></div>');
        return;
    }
    ejecutarCerrarYCobrar(idPedido, null);
}

async function ejecutarCerrarYCobrar(idPedido, btn) {
    if (mutandoCuenta) return;
    mutandoCuenta = true;
    if (btn) {
        btn.disabled = true;
        btn.textContent = 'CERRANDO CUENTA...';
    }
    try {
        await api('api/pedidos/' + idPedido + '/cerrar', 'POST', {});
        cerrarModal();
        await cargarCobro(false);
        abrirCobro(idPedido);
    } catch (e) {
        mostrarAviso(e.message, true);
        if (btn) {
            btn.disabled = false;
            btn.textContent = 'SÍ, CERRAR Y COBRAR';
        }
    } finally {
        mutandoCuenta = false;
    }
}

// ---------- Ventana de cobro ----------

// Abre la ventana de cobro del pedido que eligió el cajero
function abrirCobro(idPedido) {
    pedidoCobro = pendientes.find(p => p.idPedido === idPedido);
    if (!pedidoCobro) {
        mostrarAviso('Ese pedido ya no está por cobrar', true);
        return;
    }
    // Sin caja solo se pueden confirmar los pedidos de app
    if (!caja && !pedidoCobro.esDeApp) {
        mostrarAviso('Abre la caja antes de cobrar', true);
        enfocarAbrirCaja();
        return;
    }
    metodoElegido = 'EFECTIVO';
    dibujarVentanaCobro();
}

// Renglones que se cobran. El servidor ya no manda los cancelados, pero se deja el filtro por si acaso
function cobrables(p) {
    return (p.detalles || []).filter(d => d.estado !== 'CANCELADO');
}

// Extrae los nombres de extras de un detalle (acepta [{nombre, precio}] o strings)
function extrasDeDetalle(d) {
    return (d.extras || []).map(e => {
        if (typeof e === 'string') return e;
        if (!e || !e.nombre) return '';
        const precio = Number(e.precio || 0);
        return precio > 0 ? e.nombre + ' (+' + dinero(precio) + ')' : e.nombre;
    }).filter(Boolean);
}

// Texto del renglón en el modal; incluye unidad kg, extras y cortesías
function lineaTicket(d) {
    const cant = textoCantidad(d.cantidad, d.unidadVenta);
    const extras = extrasDeDetalle(d);
    const extrasHtml = extras.length
            ? '<small class="receipt-extras">+ ' + escapar(extras.join(', ')) + '</small>' : '';
    const nombre = cant + ' x ' + escapar(d.producto) + (d.cortesia ? ' (cortesía)' : '') + extrasHtml;
    return '<div class="receipt-line"><span>' + nombre + '</span><span>' + dinero(d.importe) + '</span></div>';
}

// Pinta la ventana de cobro con el total, el método, billetes rápidos y validaciones anti-dedazo
function dibujarVentanaCobro() {
    const p = pedidoCobro;
    const totalNum = Number(p.total || 0);
    const lineas = cobrables(p).map(lineaTicket).join('');
    const envio = Number(p.costoEnvio || 0) > 0
            ? '<div class="receipt-line"><span>Envío</span><span>' + dinero(p.costoEnvio) + '</span></div>' : '';
    const descuento = Number(p.descuento || 0) > 0
            ? '<div class="receipt-line"><span>Descuento</span><span>-' + dinero(p.descuento) + '</span></div>' : '';
    const botonReabrir = '<button class="btn secondary full" type="button" onclick="reabrirCuentaDesdeCaja(' + p.idPedido + ', this)">REABRIR CUENTA</button>';

    // Pedido de app: ya se pagó en DiDi o Uber, no se elige método ni se recibe dinero
    if (p.esDeApp) {
        abrirModal(
            '<div class="modal-basic"><h2>Confirmar pedido de app - ' + escapar(p.destino) + '</h2>'
            + '<p class="muted">Folio ' + escapar(p.folio) + (NOMBRES_CANAL_COBRO[p.canal] ? ' · ' + escapar(NOMBRES_CANAL_COBRO[p.canal]) : '') + '</p>'
            + lineas + envio + descuento
            + '<div class="receipt-line receipt-total"><strong>TOTAL</strong><strong>' + dinero(p.total) + '</strong></div>'
            + '<p class="muted">El cliente ya pagó en la app. No entra dinero a la caja.</p>'
            + '<button class="btn primary full" id="botonCobrar" onclick="cobrarPedido()">CONFIRMAR PAGO EN APP</button>'
            + botonReabrir
            + '<button class="btn secondary full" onclick="cerrarModal()">REGRESAR</button></div>');
        return;
    }

    const billetes = [
        {etiqueta: 'Exacto', monto: totalNum, esExacto: true},
        {etiqueta: '$50', monto: 50, esExacto: false},
        {etiqueta: '$100', monto: 100, esExacto: false},
        {etiqueta: '$200', monto: 200, esExacto: false},
        {etiqueta: '$500', monto: 500, esExacto: false},
        {etiqueta: '$1,000', monto: 1000, esExacto: false}
    ];
    const chipsBilletes = '<div class="billetes-rapidos" aria-label="Billetes rápidos">'
            + billetes.map(b => {
                const deshabilitado = !b.esExacto && b.monto < totalNum;
                return '<button type="button" class="chip compact-chip" data-billete="' + b.monto.toFixed(2) + '" '
                        + (deshabilitado ? 'disabled ' : '')
                        + 'onclick="ponerMontoRecibido(' + b.monto + ')">' + b.etiqueta + '</button>';
            }).join('')
            + '</div>';

    let seccionMetodo = '';
    if (metodoElegido === 'EFECTIVO') {
        seccionMetodo = '<div class="field"><label for="montoRecibido">Efectivo recibido</label>'
                + '<input id="montoRecibido" type="number" min="0" step="0.50" value="' + totalNum.toFixed(2) + '" onfocus="this.select()" oninput="calcularCambio()">'
                + chipsBilletes + '</div>'
                + '<div id="avisoCambioAlto" class="warning-bar" hidden>'
                + '  <span id="textoCambioAlto"></span>'
                + '  <label class="check-comparar check-verificacion"><input id="confirmarCambioAlto" type="checkbox" onchange="actualizarEstadoBotonCobrar()"> Confirmo que el efectivo recibido es correcto</label>'
                + '</div>'
                + '<div class="receipt-line receipt-total"><strong>CAMBIO</strong><strong id="cambio">$0.00</strong></div>';
    } else if (metodoElegido === 'TRANSFERENCIA') {
        seccionMetodo = '<div class="warning-bar">'
                + '  <div>Con transferencia se cobra el total exacto de <strong>' + dinero(totalNum) + '</strong>.</div>'
                + '  <label class="check-comparar check-verificacion"><input id="confirmarComprobante" type="checkbox" onchange="actualizarEstadoBotonCobrar()"> Confirmo que verifiqué la transferencia por ' + dinero(totalNum) + ' en la cuenta</label>'
                + '</div>';
    } else {
        seccionMetodo = '<div class="warning-bar">Verifica que la terminal bancaria aprobó el cobro por <strong>' + dinero(totalNum) + '</strong> antes de confirmar.</div>';
    }

    abrirModal(
        '<div class="modal-basic"><h2>Cobrar - ' + escapar(p.destino) + '</h2>'
        + '<p class="muted">Folio ' + escapar(p.folio) + (NOMBRES_CANAL_COBRO[p.canal] ? ' · ' + escapar(NOMBRES_CANAL_COBRO[p.canal]) : '') + '</p>'
        + lineas + envio + descuento
        + '<div class="receipt-line receipt-total"><strong>TOTAL</strong><strong>' + dinero(p.total) + '</strong></div>'
        + '<div class="metodos-pago">'
        + '<button type="button" class="category-tab ' + (metodoElegido === 'EFECTIVO' ? 'active' : '') + '" onclick="elegirMetodo(\'EFECTIVO\')">EFECTIVO</button>'
        + '<button type="button" class="category-tab ' + (metodoElegido === 'TARJETA' ? 'active' : '') + '" onclick="elegirMetodo(\'TARJETA\')">TARJETA</button>'
        + '<button type="button" class="category-tab ' + (metodoElegido === 'TRANSFERENCIA' ? 'active' : '') + '" onclick="elegirMetodo(\'TRANSFERENCIA\')">TRANSFERENCIA</button>'
        + '</div>'
        + seccionMetodo
        + '<button class="btn primary full" id="botonCobrar" onclick="cobrarPedido()">CONFIRMAR COBRO</button>'
        + botonReabrir
        + '<button class="btn secondary full" onclick="cerrarModal()">REGRESAR</button></div>');

    if (metodoElegido === 'EFECTIVO') {
        calcularCambio();
    } else {
        actualizarEstadoBotonCobrar();
    }
}

// Reabre una cuenta en POR_COBRAR -> ABIERTO desde la ventana de cobro
async function reabrirCuentaDesdeCaja(idPedido, btn) {
    if (mutandoCuenta) return;
    mutandoCuenta = true;
    if (btn) {
        btn.disabled = true;
        btn.textContent = 'REABRIENDO...';
    }
    try {
        await api('api/pedidos/' + idPedido + '/reabrir', 'POST', {});
        cerrarModal();
        mostrarAviso('Cuenta reabierta. Ya pueden agregarle más productos.');
        await cargarCobro(false);
    } catch (e) {
        mostrarAviso(e.message, true);
        if (btn) {
            btn.disabled = false;
            btn.textContent = 'REABRIR CUENTA';
        }
    } finally {
        mutandoCuenta = false;
    }
}

// Cambia entre efectivo, tarjeta y transferencia y vuelve a pintar la ventana
function elegirMetodo(metodo) {
    metodoElegido = metodo;
    dibujarVentanaCobro();
}

// Llena el efectivo recibido desde un chip rápido de billete
function ponerMontoRecibido(monto) {
    const campo = document.getElementById('montoRecibido');
    if (!campo) return;
    campo.value = Number(monto).toFixed(2);
    calcularCambio();
}

function actualizarEstadoBotonCobrar() {
    const boton = document.getElementById('botonCobrar');
    if (!boton || !pedidoCobro || pedidoCobro.esDeApp) return;

    if (metodoElegido === 'TRANSFERENCIA') {
        const check = document.getElementById('confirmarComprobante');
        boton.disabled = !(check && check.checked);
        return;
    }
    if (metodoElegido === 'TARJETA') {
        boton.disabled = false;
        return;
    }
    const campo = document.getElementById('montoRecibido');
    const recibido = campo ? (Number(campo.value) || 0) : 0;
    const cambio = recibido - Number(pedidoCobro.total || 0);
    if (cambio < 0) {
        boton.disabled = true;
        return;
    }
    if (cambio > 1000) {
        const checkAlto = document.getElementById('confirmarCambioAlto');
        boton.disabled = !(checkAlto && checkAlto.checked);
        return;
    }
    boton.disabled = false;
}

// Muestra el cambio mientras se escribe lo recibido, valida cambio alto y marca el chip activo
function calcularCambio() {
    const campo = document.getElementById('montoRecibido');
    if (!campo) return;
    const recibido = Number(campo.value) || 0;
    const cambio = recibido - Number(pedidoCobro.total || 0);
    const cambioEl = document.getElementById('cambio');
    if (cambioEl) {
        cambioEl.textContent = cambio >= 0 ? dinero(cambio) : 'Falta ' + dinero(-cambio);
        cambioEl.classList.toggle('cambio-negativo', cambio < 0);
    }

    const avisoAlto = document.getElementById('avisoCambioAlto');
    const textoAlto = document.getElementById('textoCambioAlto');
    const checkAlto = document.getElementById('confirmarCambioAlto');
    if (avisoAlto && textoAlto) {
        const esAlto = cambio > 1000;
        if (esAlto && avisoAlto.hidden && checkAlto) {
            checkAlto.checked = false;
        }
        avisoAlto.hidden = !esAlto;
        if (esAlto) {
            textoAlto.textContent = 'Cambio muy alto (' + dinero(cambio) + '). Verifica el efectivo recibido.';
        }
    }

    document.querySelectorAll('[data-billete]').forEach(btn => {
        btn.classList.toggle('on', !btn.disabled && Math.abs(Number(btn.dataset.billete) - recibido) < 0.005);
    });
    actualizarEstadoBotonCobrar();
}

/**
 * POST /api/cobros/{idPedido} con el método y lo recibido.
 * Si sale bien muestra el ticket de pago, limpia la URL y guarda el ticket para reimpresión.
 */
async function cobrarPedido() {
    if (cobrando) return;
    const campo = document.getElementById('montoRecibido');
    const recibido = campo ? Number(campo.value) : Number(pedidoCobro.total);
    const boton = document.getElementById('botonCobrar');
    const textoOriginal = boton ? boton.textContent : 'CONFIRMAR COBRO';
    const idPedidoActual = pedidoCobro.idPedido;

    cobrando = true;
    if (boton) {
        boton.disabled = true;
        boton.textContent = 'COBRANDO...';
    }
    let resultado;
    try {
        resultado = await api('api/cobros/' + idPedidoActual, 'POST', {
            metodo: metodoElegido,
            montoRecibido: recibido
        });
    } catch (e) {
        mostrarAviso(e.message, true);
        cobrando = false;
        await cargarCobro(false);
        const siguePendiente = pendientes.some(p => p.idPedido === idPedidoActual);
        if (!siguePendiente) {
            cerrarModal();
        } else if (boton) {
            boton.disabled = false;
            boton.textContent = textoOriginal;
            actualizarEstadoBotonCobrar();
        }
        return;
    }
    cobrando = false;
    history.replaceState(null, '', 'cobro.jsp');
    mostrarTicketPago(resultado);
    await cargarCobro(false);
}

// Reimprime el último comprobante pagado en la sesión actual
function reimprimirUltimoTicket() {
    if (!ultimoTicket) return;
    const contTicket = document.getElementById('ticketImpresion');
    if (contTicket) {
        contTicket.innerHTML = ultimoTicket.htmlImpresion;
    }
    window.print();
}

// Después de cobrar muestra el ticket con lo pagado y el cambio (solo en efectivo)
function mostrarTicketPago(resultado) {
    const p = pedidoCobro;
    const fechaHora = new Date().toLocaleString('es-MX');
    const cajero = document.body.dataset.usuario || 'Caja';
    const esEfectivo = resultado.metodo === 'EFECTIVO';
    const items = cobrables(p);
    const lineas = items.map(lineaTicket).join('');
    const envio = Number(p.costoEnvio || 0) > 0
            ? '<div class="receipt-line"><span>Envío</span><span>' + dinero(p.costoEnvio) + '</span></div>' : '';
    const descuento = Number(p.descuento || 0) > 0
            ? '<div class="receipt-line"><span>Descuento</span><span>-' + dinero(p.descuento) + '</span></div>' : '';
    const textoMetodo = resultado.metodo === 'PLATAFORMA' ? 'Pago en app' : 'Pago con ' + resultado.metodo.toLowerCase();

    const filasTicket = items.map(d => {
        const cant = textoCantidad(d.cantidad, d.unidadVenta);
        const extras = extrasDeDetalle(d);
        const extrasTk = extras.length
                ? '<div class="tk-extras">+ ' + escapar(extras.join(', ')) + '</div>' : '';
        const nombre = escapar(d.producto) + (d.cortesia ? ' (CORTESÍA)' : '') + extrasTk;
        return '<tr><td>' + escapar(cant) + '</td><td>' + nombre + '</td><td class="num">' + dinero(d.importe) + '</td></tr>';
    }).join('');
    const filaEnvio = Number(p.costoEnvio || 0) > 0
            ? '<tr><td>1</td><td>Costo de envío</td><td class="num">' + dinero(p.costoEnvio) + '</td></tr>' : '';
    const filaDescuento = Number(p.descuento || 0) > 0
            ? '<tr><td></td><td>Descuento</td><td class="num">-' + dinero(p.descuento) + '</td></tr>' : '';
    const filaCambioTicket = esEfectivo
            ? '  <div><span>Cambio</span><span>' + dinero(resultado.cambio) + '</span></div>' : '';
    const filaCambioModal = esEfectivo
            ? '<div class="receipt-line"><span>Cambio</span><span>' + dinero(resultado.cambio) + '</span></div>' : '';

    const htmlImpresion =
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
            + '<tbody>' + filasTicket + filaEnvio + filaDescuento + '</tbody></table>'
            + '<div class="tk-sep"></div>'
            + '<div class="tk-totales">'
            + '  <div class="tk-total-mayor"><span>TOTAL</span><strong>' + dinero(resultado.total) + '</strong></div>'
            + '  <div><span>' + escapar(textoMetodo) + '</span><span>' + dinero(resultado.montoRecibido) + '</span></div>'
            +    filaCambioTicket
            + '</div>'
            + '<div class="tk-sep"></div>'
            + '<div class="tk-pie"><p>¡Gracias por tu visita!</p><small>Este comprobante no es factura fiscal</small></div>';

    const contTicket = document.getElementById('ticketImpresion');
    if (contTicket) {
        contTicket.innerHTML = htmlImpresion;
    }

    ultimoTicket = { folio: resultado.folio, htmlImpresion: htmlImpresion };
    const btnReimprimir = document.getElementById('btnReimprimirTicket');
    if (btnReimprimir) {
        btnReimprimir.hidden = false;
    }

    abrirModal(
        '<div class="modal-basic"><h2>Ticket de pago - ' + escapar(p.destino) + '</h2>'
        + '<p class="muted">Folio ' + escapar(resultado.folio) + ' · ' + escapar(fechaHora) + '</p>'
        + lineas + envio + descuento
        + '<div class="receipt-line receipt-total"><strong>TOTAL</strong><strong>' + dinero(resultado.total) + '</strong></div>'
        + '<div class="receipt-line"><span>' + escapar(textoMetodo) + '</span><span>' + dinero(resultado.montoRecibido) + '</span></div>'
        + filaCambioModal
        + '<p class="muted">¡Gracias por tu visita!</p>'
        + '<button class="btn primary full" onclick="window.print()">IMPRIMIR TICKET</button>'
        + '<button class="btn secondary full" onclick="cerrarModal()">SIGUIENTE COBRO</button></div>');
    mostrarAviso('Pedido ' + resultado.folio + ' pagado');
}

// ---------- Inicio ----------

// Arranque de la pantalla: carga la caja, los pendientes y programa el auto-refresco
async function iniciar() {
    await cargarCobro(false);
    // cobro.jsp?pedido=8 abre directo la ventana de ese pedido (o espera a abrir caja)
    if (pedidoPendienteUrl && pendientes.some(p => p.idPedido === pedidoPendienteUrl)) {
        const pedido = pendientes.find(p => p.idPedido === pedidoPendienteUrl);
        if (caja || (pedido && pedido.esDeApp)) {
            const idAbrir = pedidoPendienteUrl;
            pedidoPendienteUrl = 0;
            abrirCobro(idAbrir);
        } else {
            enfocarAbrirCaja();
        }
    }
    setInterval(() => cargarCobro(true), INTERVALO_COBRO);
}

iniciar();
