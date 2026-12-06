/*
 * reportes.js - Script de reportes.jsp (Reporte de ventas).
 * Todos los filtros actualizan al instante. Diseño compacto para minimizar scroll:
 * tarjetas directas, resumen en palabras claras, gráfica o lista con interruptor,
 * platillos estrella, desglose por tipo de venta, cómo te pagaron y control del turno.
 * Taquería Mi Buen · Punto de Venta
 */

let reporte = null;
let periodoAbierto = null;
let pedidosDelPeriodo = [];   // caché del último modal de pedidos (evita interpolar folios en onclick)
let vistaDetalle = 'GRAFICA'; // 'GRAFICA' o 'LISTA'
let peticionActual = 0;       // evita respuestas atrasadas si el usuario cambia rápido de filtro

const NOMBRES_TIPO_PEDIDO = {
    LOCAL: 'Comedor',
    LLEVAR: 'Para llevar',
    DOMICILIO: 'A domicilio'
};

const NOMBRES_METODO_PAGO = {
    EFECTIVO: 'Efectivo',
    TARJETA: 'Tarjeta',
    TRANSFERENCIA: 'Transferencia',
    PLATAFORMA: 'App'
};

function formatearMetodoPago(metodo) {
    if (!metodo) return '';
    const clave = String(metodo).trim().toUpperCase();
    return NOMBRES_METODO_PAGO[clave] || String(metodo);
}

// ---------- Fechas ----------

function textoFecha(fecha) {
    const mes = String(fecha.getMonth() + 1).padStart(2, '0');
    const dia = String(fecha.getDate()).padStart(2, '0');
    return fecha.getFullYear() + '-' + mes + '-' + dia;
}

function fechaCorta(texto) {
    const p = texto.split('-');
    return p[2] + '/' + p[1] + '/' + p[0];
}

function textoPedidos(cantidad) {
    return cantidad + (cantidad === 1 ? ' pedido' : ' pedidos');
}

function textoPagos(cantidad) {
    return cantidad + (cantidad === 1 ? ' pago' : ' pagos');
}

function marcarChip(clave) {
    document.querySelectorAll('.rapidos .chip').forEach(b => b.classList.toggle('on', b.dataset.rapido === clave));
}

function actualizarVisibilidadAgrupar() {
    const inicio = document.getElementById('fechaInicio').value;
    const fin = document.getElementById('fechaFin').value;
    const wrap = document.getElementById('wrapAgrupar');
    if (wrap) {
        wrap.hidden = Boolean(inicio && fin && inicio === fin);
    }
}

// Un solo toque cambia fechas, ajusta agrupación inteligente y genera el reporte al instante.
function elegirRapido(rapido) {
    const hoy = new Date();
    let inicio = new Date(hoy);
    let fin = new Date(hoy);

    if (rapido === 'AYER') {
        inicio.setDate(hoy.getDate() - 1);
        fin = new Date(inicio);
        document.getElementById('agrupar').value = 'DIA';
    } else if (rapido === 'SEMANA') {
        const dia = (hoy.getDay() + 6) % 7; // lunes = 0
        inicio.setDate(hoy.getDate() - dia);
        document.getElementById('agrupar').value = 'DIA';
    } else if (rapido === 'MES') {
        inicio = new Date(hoy.getFullYear(), hoy.getMonth(), 1);
        // Si apenas van pocos días del mes se ve mejor por día; si van más de 10 días, por semana
        document.getElementById('agrupar').value = hoy.getDate() > 10 ? 'SEMANA' : 'DIA';
    } else if (rapido === 'MES_PASADO') {
        inicio = new Date(hoy.getFullYear(), hoy.getMonth() - 1, 1);
        fin = new Date(hoy.getFullYear(), hoy.getMonth(), 0);
        document.getElementById('agrupar').value = 'SEMANA';
    } else {
        document.getElementById('agrupar').value = 'DIA';
    }

    document.getElementById('fechaInicio').value = textoFecha(inicio);
    document.getElementById('fechaFin').value = textoFecha(fin);
    document.getElementById('campoFechas').hidden = true;
    document.getElementById('campoFechas').classList.remove('invalid');
    marcarChip(rapido);
    actualizarVisibilidadAgrupar();
    generarReporte();
}

function mostrarFechasPersonalizadas() {
    document.getElementById('campoFechas').hidden = false;
    marcarChip('FECHAS');
    document.getElementById('fechaInicio').focus();
}

function alCambiarFechaManual() {
    marcarChip('FECHAS');
    document.getElementById('campoFechas').classList.remove('invalid');
    actualizarVisibilidadAgrupar();
    generarReporte();
}

function cambiarVistaDetalle(modo) {
    vistaDetalle = modo;
    if (reporte) dibujarReporte();
}

// ---------- Generar ----------

async function generarReporte() {
    const inicio = document.getElementById('fechaInicio').value;
    const fin = document.getElementById('fechaFin').value;
    const agrupar = document.getElementById('agrupar').value;
    const origen = document.getElementById('origen').value;
    const comparar = document.getElementById('comparar').checked;
    const hoy = textoFecha(new Date());

    actualizarVisibilidadAgrupar();

    if (!inicio || !fin || inicio > fin || fin > hoy) {
        document.getElementById('campoFechas').hidden = false;
        document.getElementById('campoFechas').classList.add('invalid');
        mostrarAviso('El rango de fechas no es válido', true);
        return;
    }

    const idConsulta = ++peticionActual;
    try {
        const datos = await api('api/reportes/ventas?inicio=' + inicio + '&fin=' + fin
                + '&agrupar=' + agrupar + '&comparar=' + comparar + '&origen=' + origen);
        if (idConsulta !== peticionActual) return;
        reporte = datos;
        document.getElementById('toast').className = '';
        document.getElementById('btnImprimir').hidden = false;
        dibujarReporte();
    } catch (e) {
        if (idConsulta !== peticionActual) return;
        document.getElementById('btnImprimir').hidden = true;
        if (e.estado === 400) {
            document.getElementById('campoFechas').hidden = false;
            document.getElementById('campoFechas').classList.add('invalid');
            mostrarAviso(e.message, true);
        } else {
            document.getElementById('reporte').innerHTML = '<div class="card empty"><strong>No se pudo cargar el reporte</strong>'
                    + '<button class="btn primary compact" type="button" onclick="generarReporte()">REINTENTAR</button></div>';
        }
    }
}

function dibujarReporte() {
    const r = reporte;
    const montoSinCobrar = Number(r.totalSinCobrar || 0);
    const textoMontoSinCobrar = montoSinCobrar > 0 ? ' por <strong>' + dinero(montoSinCobrar) + '</strong>' : '';
    document.getElementById('avisoReporte').innerHTML = r.pedidosSinCobrar > 0
            ? '<div class="aviso-reporte aviso-reporte-flex">'
              + '<span>Hay ' + textoPedidos(r.pedidosSinCobrar) + ' sin cobrar' + textoMontoSinCobrar
              + ' en este periodo; todavía no entran en el total.</span>'
              + '<a class="aviso-reporte-link" href="cobro.jsp">Ir a cobro →</a>'
              + '</div>'
            : '';

    const sinVentas = r.pedidosCobrados === 0;
    const promedio = r.pedidosCobrados > 0 ? Number(r.totalVendido) / r.pedidosCobrados : 0;
    const comparar = r.totalAnterior != null;
    const vsTexto = !comparar ? '' : ' vs. ' + fechaCorta(r.inicioAnterior) + ' al ' + fechaCorta(r.finAnterior);

    let html = '<div class="reporte-izq">';

    // 1. Tres tarjetas directas y compactas
    html += '<div class="tarjetas-reporte">'
            + tarjeta('Total vendido', dinero(r.totalVendido), cambioDinero(r.totalVendido, r.totalAnterior, vsTexto))
            + tarjeta('Pedidos cobrados', String(r.pedidosCobrados), cambioPedidos(r.pedidosCobrados, r.pedidosAnterior, vsTexto))
            + tarjeta('Promedio por pedido', dinero(promedio),
                    r.pedidosCobrados > 0 ? '<small>Promedio por cuenta</small>' : '<small>Sin ventas</small>')
            + '</div>';

    if (sinVentas) {
        html += '<div class="card empty"><strong>Sin ventas en este filtro</strong>Prueba con otro periodo o selecciona «Todas» en Ventas.</div>';
    } else {
        // 2. Explicación directa en palabras
        html += resumenEnPalabrasHtml(r, promedio);

        // 3. Un solo bloque visual (sin duplicar gráfica + lista)
        const mostrarGrafica = (r.periodos && r.periodos.length > 1) || comparar;
        if (!mostrarGrafica) {
            html += '<section class="card bloque-dia-unico">'
                    + '<div><strong>Pedidos cobrados del ' + fechaCorta(r.fechaInicio) + '</strong>'
                    + '<small>Toca para revisar cada cuenta y lo que pidió el cliente.</small></div>'
                    + '<button class="btn primary compact" type="button" onclick="verPedidos(0)">VER ' + r.pedidosCobrados
                    + (r.pedidosCobrados === 1 ? ' PEDIDO' : ' PEDIDOS') + '</button>'
                    + '</section>';
        } else {
            html += bloquePeriodosHtml(r);
        }
    }

    html += controlTurnoHtml(r);

    html += '</div><div class="reporte-der">'
            + productosHtml(r.productos, Number(r.totalVendido))
            + metodosPagoHtml(r)
            + origenesHtml(r)
            + '</div>';

    document.getElementById('reporte').innerHTML = html;
}

function tarjeta(titulo, valor, detalle) {
    return '<div class="card tarjeta-reporte"><span>' + titulo + '</span><strong>' + valor + '</strong>' + detalle + '</div>';
}

function resumenEnPalabrasHtml(r, promedio) {
    const esUnDia = r.fechaInicio === r.fechaFin;
    const etiquetaOrigen = {
        TODOS: '',
        COMEDOR: ' en comedor',
        LLEVAR: ' para llevar',
        APPS: ' en DiDi / Uber'
    }[r.origen || 'TODOS'] || '';

    const inicioTxt = esUnDia
            ? 'El ' + fechaCorta(r.fechaInicio)
            : 'Del ' + fechaCorta(r.fechaInicio) + ' al ' + fechaCorta(r.fechaFin);

    const puntos = [];
    puntos.push(inicioTxt + ' vendiste <strong>' + dinero(r.totalVendido) + '</strong>' + etiquetaOrigen
            + ' en <strong>' + textoPedidos(r.pedidosCobrados)
            + '</strong> (promedio de <strong>' + dinero(promedio) + '</strong> por cuenta).');

    if (r.totalAnterior != null) {
        const diff = Number(r.totalVendido) - Number(r.totalAnterior);
        const ant = Number(r.totalAnterior);
        const rangoAnt = r.inicioAnterior === r.finAnterior
                ? 'el ' + fechaCorta(r.inicioAnterior)
                : 'del ' + fechaCorta(r.inicioAnterior) + ' al ' + fechaCorta(r.finAnterior);
        if (diff > 0) {
            const pct = ant > 0 ? ' (+' + (diff / ant * 100).toFixed(1) + '%)' : '';
            puntos.push('<span class="texto-sube">Subieron tus ventas:</span> <strong>' + dinero(diff) + ' más</strong> que ' + rangoAnt + pct + '.');
        } else if (diff < 0) {
            const pct = ant > 0 ? ' (-' + (Math.abs(diff) / ant * 100).toFixed(1) + '%)' : '';
            puntos.push('<span class="texto-baja">Bajaron tus ventas:</span> <strong>' + dinero(Math.abs(diff)) + ' menos</strong> que ' + rangoAnt + pct + '.');
        } else {
            puntos.push('Vendiste lo mismo que ' + rangoAnt + '.');
        }
    }

    if (r.periodos && r.periodos.length > 1) {
        const mejor = encontrarMejorPeriodo(r.periodos);
        if (mejor && Number(mejor.total) > 0) {
            const etiqueta = {DIA: 'Tu mejor día', SEMANA: 'Tu mejor semana', MES: 'Tu mejor mes'}[r.agrupar] || 'Tu mejor periodo';
            puntos.push(etiqueta + ' fue <strong>' + escapar(mejor.etiqueta) + '</strong> con <strong>'
                    + dinero(mejor.total) + '</strong> (' + textoPedidos(mejor.pedidos) + ').');
        }
    }

    if (r.productos && r.productos.length > 0) {
        const top = r.productos[0];
        puntos.push('Tu platillo estrella fue <strong>' + escapar(top.nombre) + '</strong>: <strong>'
                + cantidadTexto(top) + '</strong> (' + dinero(top.importe) + ').');
    }

    return '<section class="card resumen-claro">'
            + '<h2>Lo más importante</h2>'
            + '<ul>' + puntos.map(t => '<li>' + t + '</li>').join('') + '</ul>'
            + '</section>';
}

function encontrarMejorPeriodo(periodos) {
    let mejor = null;
    for (const p of periodos) {
        if (!mejor || Number(p.total) > Number(mejor.total)) mejor = p;
    }
    return mejor;
}

// Tarjeta con interruptor Gráfica / Lista en el mismo lugar para evitar scroll largo
function bloquePeriodosHtml(r) {
    const comparar = r.totalAnterior != null;
    const mejor = r.periodos.length > 1 ? encontrarMejorPeriodo(r.periodos) : null;
    const titulo = {DIA: 'Ventas por día', SEMANA: 'Ventas por semana', MES: 'Ventas por mes'}[r.agrupar];

    const switcher = '<div class="vista-switch" role="group" aria-label="Formato">'
            + '<button class="switch-btn' + (vistaDetalle === 'GRAFICA' ? ' on' : '') + '" type="button" onclick="cambiarVistaDetalle(\'GRAFICA\')">Gráfica</button>'
            + '<button class="switch-btn' + (vistaDetalle === 'LISTA' ? ' on' : '') + '" type="button" onclick="cambiarVistaDetalle(\'LISTA\')">Lista</button>'
            + '</div>';

    let cuerpo = '';
    if (vistaDetalle === 'LISTA') {
        const filas = r.periodos.map((p, i) => {
            const esMejor = mejor && p === mejor && Number(p.total) > 0;
            const badge = esMejor ? ' <span class="pill green">Mejor</span>' : '';
            const antTxt = comparar ? ' · Antes: ' + dinero(p.totalAnterior) : '';
            return '<button class="renglon-reporte renglon-compacto" type="button" onclick="verPedidos(' + i + ')">'
                    + '<span><strong>' + escapar(p.etiqueta) + badge + '</strong>'
                    + '<small>' + textoPedidos(p.pedidos) + antTxt + '</small></span>'
                    + '<span class="monto-renglon"><strong>' + dinero(p.total) + '</strong></span>'
                    + '</button>';
        }).join('');
        cuerpo = '<div class="lista-desglose lista-desglose-scroll">' + filas + '</div>';
    } else {
        let maximo = 0;
        r.periodos.forEach(p => {
            maximo = Math.max(maximo, Number(p.total), comparar ? Number(p.totalAnterior) : 0);
        });
        const minAncho = comparar ? 88 : 70;
        const columnas = r.periodos.map((p, i) => {
            const alto = maximo > 0 ? Math.round(Number(p.total) / maximo * 100) : 0;
            const esMejor = mejor && p === mejor && Number(p.total) > 0;
            let barras = '';
            if (comparar) {
                const altoAnt = maximo > 0 ? Math.round(Number(p.totalAnterior) / maximo * 100) : 0;
                barras += '<div class="barra anterior" style="height:' + altoAnt + '%" title="Antes: ' + dinero(p.totalAnterior) + '"></div>';
            }
            barras += '<div class="barra' + (esMejor ? ' mejor' : '') + '" style="height:' + alto + '%"></div>';
            return '<button class="columna-wrap" type="button" style="min-width:' + minAncho + 'px" onclick="verPedidos(' + i + ')" '
                    + 'title="' + escapar(p.etiqueta) + ': ' + dinero(p.total) + ' (' + textoPedidos(p.pedidos) + ')">'
                    + '<span class="monto">' + dineroCorto(p.total) + '</span>'
                    + '<div class="barras">' + barras + '</div>'
                    + '<span class="etiqueta-col">' + escapar(p.etiqueta) + (esMejor ? ' ★' : '') + '</span>'
                    + '</button>';
        }).join('');
        const leyenda = comparar
                ? '<span class="cuadro anterior"></span> Periodo anterior &nbsp; <span class="cuadro"></span> Actual · '
                : '';
        cuerpo = '<div class="grafica-scroll"><div class="grafica">' + columnas + '</div></div>'
                + '<small class="leyenda">' + leyenda + 'Toca cualquier barra para ver sus pedidos (★ = mejor).</small>';
    }

    return '<section class="card grafica-reporte">'
            + '<div class="grafica-cabeza"><h2>' + titulo + '</h2>' + switcher + '</div>'
            + cuerpo
            + '</section>';
}

function cambioDinero(actual, anterior, vsTexto) {
    if (anterior == null) return '';
    const diff = Number(actual) - Number(anterior);
    const pct = Number(anterior) > 0 ? ' (' + Math.abs(diff / Number(anterior) * 100).toFixed(1) + '%)' : '';
    return flecha(diff) + dinero(Math.abs(diff)) + pct + vsTexto + '</small>';
}

function cambioPedidos(actual, anterior, vsTexto) {
    if (anterior == null) return '';
    const diff = actual - anterior;
    return flecha(diff) + textoPedidos(Math.abs(diff)) + '</small>';
}

function flecha(diff) {
    if (diff > 0) return '<small class="sube">▲ ';
    if (diff < 0) return '<small class="baja">▼ ';
    return '<small>= ';
}

function dineroCorto(cantidad) {
    return '$' + Math.round(Number(cantidad)).toLocaleString('es-MX');
}

function productosHtml(productos, totalVendido) {
    let filas = '';
    (productos || []).forEach((p, i) => {
        const importe = Number(p.importe || 0);
        const pct = totalVendido > 0 ? Math.round(importe / totalVendido * 100) : 0;
        const ancho = Math.min(100, Math.max(pct, importe > 0 ? 3 : 0));
        filas += '<li class="item-con-barra">'
                + '<div class="item-barra-top">'
                + '  <div class="prod-rep-info">'
                + '    <strong>' + (i + 1) + '. ' + escapar(p.nombre) + '</strong>'
                + '    <small>' + cantidadTexto(p) + (pct > 0 ? ' · ' + pct + '%' : '') + '</small>'
                + '  </div>'
                + '  <strong class="prod-rep-monto">' + dinero(importe) + '</strong>'
                + '</div>'
                + '<div class="barra-progreso" aria-hidden="true"><span style="width:' + ancho + '%"></span></div>'
                + '</li>';
    });
    if (!filas) {
        filas = '<li class="vacio">Sin productos vendidos</li>';
    }
    return '<section class="card productos-reporte">'
            + '<h2>Lo que más se vendió</h2>'
            + '<ol>' + filas + '</ol>'
            + '</section>';
}

// Tarjeta "Cómo te pagaron" (Efectivo, Tarjeta, Transferencia, Apps con barras horizontales)
function metodosPagoHtml(r) {
    const metodos = r.porMetodoPago || [];
    if (metodos.length === 0) {
        return '';
    }
    const total = Number(r.totalVendido || 0);
    const filas = metodos.map(m => {
        const monto = Number(m.total || 0);
        const pct = m.porcentaje != null ? Math.round(Number(m.porcentaje))
                : (total > 0 ? Math.round(monto / total * 100) : 0);
        const ancho = Math.min(100, Math.max(pct, monto > 0 ? 3 : 0));
        const etiqueta = m.etiqueta || formatearMetodoPago(m.clave);
        return '<li class="item-con-barra">'
                + '<div class="item-barra-top">'
                + '  <div class="prod-rep-info"><strong>' + escapar(etiqueta) + '</strong>'
                + '  <small>' + textoPagos(Number(m.pagos || 0)) + ' · ' + pct + '%</small></div>'
                + '  <strong class="prod-rep-monto">' + dinero(monto) + '</strong>'
                + '</div>'
                + '<div class="barra-progreso" aria-hidden="true"><span style="width:' + ancho + '%"></span></div>'
                + '</li>';
    }).join('');
    return '<section class="card productos-reporte">'
            + '<h2>Cómo te pagaron</h2>'
            + '<ol>' + filas + '</ol>'
            + '</section>';
}

// Tarjeta "Control del turno" (cancelaciones, descuentos y cortesías)
function controlTurnoHtml(r) {
    const ct = r.controlTurno;
    if (!ct) return '';

    const pedCanc = Number(ct.pedidosCancelados || 0);
    const montoPedCanc = Number(ct.montoPedidosCancelados || 0);
    const detCanc = Number(ct.detallesCancelados || 0);
    const montoDetCanc = Number(ct.montoDetallesCancelados || 0);
    const descCant = Number(ct.descuentosAplicados || 0);
    const descMonto = Number(ct.totalDescuentos || 0);
    const cortCant = Number(ct.cortesiasAplicadas || 0);
    const cortMonto = Number(ct.totalCortesias || 0);
    const cancelados = ct.cancelados || [];

    const sinIncidencias = pedCanc === 0 && detCanc === 0 && descCant === 0 && cortCant === 0;
    if (sinIncidencias) {
        return '<section class="card control-turno-card">'
                + '<div class="control-turno-cabeza"><h2>Control del turno</h2>'
                + '<span class="pill green">Todo en orden</span></div>'
                + '<p class="control-limpio">Sin cancelaciones, descuentos ni cortesías</p>'
                + '</section>';
    }

    const filas = [];
    if (pedCanc > 0) {
        filas.push('<div class="control-stat"><span class="control-label">Pedidos cancelados</span>'
                + '<strong>' + pedCanc + ' · ' + dinero(montoPedCanc) + '</strong></div>');
    }
    if (detCanc > 0) {
        filas.push('<div class="control-stat"><span class="control-label">Platillos cancelados</span>'
                + '<strong>' + detCanc + ' · ' + dinero(montoDetCanc) + '</strong></div>');
    }
    if (descCant > 0) {
        filas.push('<div class="control-stat"><span class="control-label">Descuentos aplicados</span>'
                + '<strong>' + descCant + ' · ' + dinero(descMonto) + '</strong></div>');
    }
    if (cortCant > 0) {
        filas.push('<div class="control-stat"><span class="control-label">Cortesías aplicadas</span>'
                + '<strong>' + cortCant + ' · ' + dinero(cortMonto) + '</strong></div>');
    }

    const btnDetalle = cancelados.length > 0
            ? '<button class="btn secondary compact" type="button" onclick="verDetalleControlTurno()">Ver detalle</button>'
            : '';

    return '<section class="card control-turno-card">'
            + '<div class="control-turno-cabeza"><h2>Control del turno</h2>' + btnDetalle + '</div>'
            + '<div class="control-turno-grid">' + filas.join('') + '</div>'
            + '</section>';
}

function verDetalleControlTurno() {
    if (!reporte || !reporte.controlTurno) return;
    const cancelados = reporte.controlTurno.cancelados || [];
    let filas = cancelados.map(c =>
            '<div class="renglon-reporte renglon-cancelado-detalle">'
            + '<span><strong>' + escapar(c.folio || '') + (c.destino ? ' · ' + escapar(c.destino) : '') + '</strong>'
            + '<small>' + escapar(c.fecha || '') + '</small>'
            + '<small>Motivo: ' + escapar(c.motivo || 'Sin motivo')
            + (c.autorizadaPor ? ' · Autorizó: ' + escapar(c.autorizadaPor) : '') + '</small></span>'
            + '<strong class="texto-baja">' + dinero(c.monto || 0) + '</strong>'
            + '</div>').join('');
    if (!filas) {
        filas = '<div class="empty">No hay cancelaciones registradas en este periodo.</div>';
    }
    abrirModal('<div class="modal-header"><div><h2>Detalle de cancelaciones</h2>'
            + '<p>' + cancelados.length + (cancelados.length === 1 ? ' movimiento registrado' : ' movimientos registrados') + '</p></div></div>'
            + '<div class="modal-body lista-reporte">' + filas + '</div>'
            + '<div class="modal-footer"><button class="btn secondary full" type="button" onclick="cerrarModal()">CERRAR</button></div>');
}

// Desglose sencillo: cuánto entró por comedor, para llevar y apps
function origenesHtml(r) {
    if (!r.porOrigen || r.porOrigen.length === 0 || (r.origen && r.origen !== 'TODOS')) {
        return '';
    }
    const total = Number(r.totalVendido || 0);
    const filas = r.porOrigen.map(o => {
        const monto = Number(o.total || 0);
        const pct = total > 0 ? Math.round(monto / total * 100) : 0;
        const ancho = Math.min(100, Math.max(pct, monto > 0 ? 3 : 0));
        return '<li class="item-con-barra">'
                + '<div class="item-barra-top">'
                + '  <div class="prod-rep-info"><strong>' + escapar(o.nombre) + '</strong>'
                + '  <small>' + textoPedidos(o.pedidos) + ' · ' + pct + '%</small></div>'
                + '  <strong class="prod-rep-monto">' + dinero(monto) + '</strong>'
                + '</div>'
                + '<div class="barra-progreso" aria-hidden="true"><span style="width:' + ancho + '%"></span></div>'
                + '</li>';
    }).join('');
    return '<section class="card productos-reporte">'
            + '<h2>Cómo te compraron</h2>'
            + '<ol>' + filas + '</ol>'
            + '</section>';
}

function cantidadTexto(p) {
    if (p.unidad === 'KILO') {
        return Number(p.cantidad).toLocaleString('es-MX', {maximumFractionDigits: 3}) + ' kg';
    }
    const piezas = Math.round(Number(p.cantidad));
    return piezas + (piezas === 1 ? ' pza' : ' pzas');
}

// ---------- Detalle de pedidos en modal ----------

async function verPedidos(indice) {
    periodoAbierto = reporte.periodos[indice];
    const origen = document.getElementById('origen').value;
    try {
        pedidosDelPeriodo = await api('api/reportes/ventas/pedidos?inicio=' + periodoAbierto.inicio
                + '&fin=' + periodoAbierto.fin + '&origen=' + origen);
        let filas = (pedidosDelPeriodo || []).map(p => {
            const tipoBonito = NOMBRES_TIPO_PEDIDO[p.tipo] || p.tipo;
            const metodoBonito = formatearMetodoPago(p.metodoPago);
            return '<button class="renglon-reporte" type="button" onclick="verPedido(' + p.idPedido + ')">'
                    + '<span><strong>' + escapar(p.folio) + '</strong><small>' + escapar(p.fecha) + ' · ' + escapar(tipoBonito)
                    + (metodoBonito ? ' · ' + escapar(metodoBonito) : '') + '</small></span>'
                    + '<strong>' + dinero(p.total) + '</strong></button>';
        }).join('');
        if (!filas) {
            filas = '<div class="empty">No hubo pedidos cobrados en este periodo</div>';
        }
        abrirModal('<div class="modal-header"><div><h2>Pedidos cobrados</h2><p>' + escapar(periodoAbierto.etiqueta) + ' · ' + dinero(periodoAbierto.total) + '</p></div></div>'
                + '<div class="modal-body lista-reporte">' + filas + '</div>'
                + '<div class="modal-footer"><button class="btn secondary full" type="button" onclick="cerrarModal()">CERRAR</button></div>');
    } catch (e) {
        mostrarAviso(e.message, true);
    }
}

async function verPedido(idPedido) {
    try {
        const pedido = await api('api/pedidos?id=' + idPedido);
        const enMemoria = pedidosDelPeriodo.find(x => x.idPedido === idPedido);
        const folio = pedido.folio || (enMemoria ? enMemoria.folio : ('#' + idPedido));
        let filas = '';
        (pedido.detalles || []).forEach(d => {
            const extrasArr = (d.extras || []).map(e => typeof e === 'string' ? e : (e && e.nombre ? e.nombre : '')).filter(Boolean);
            const extras = extrasArr.length ? '<small>+ ' + escapar(extrasArr.join(', ')) + '</small>' : '';
            if (d.estado === 'CANCELADO') {
                const detalleCanc = 'Cancelado'
                        + (d.motivoCancelacion ? ': ' + d.motivoCancelacion : '')
                        + (d.canceladoPor ? ' · Autorizó: ' + d.canceladoPor : '');
                filas += '<div class="renglon-reporte renglon-cancelado"><span><del>'
                        + cantidadTexto({cantidad: d.cantidad, unidad: d.unidadVenta}) + ' ' + escapar(d.producto)
                        + '</del> <span class="pill red">CANCELADO</span>'
                        + '<small>' + escapar(detalleCanc) + '</small></span>'
                        + '<strong><del>' + dinero(d.importe) + '</del></strong></div>';
                return;
            }
            let etiquetaCortesia = '';
            if (d.cortesia) {
                etiquetaCortesia = d.cortesiaPara
                        ? ' <small>(cortesía · para ' + escapar(d.cortesiaPara) + ')</small>'
                        : ' <small>(cortesía)</small>';
            }
            filas += '<div class="renglon-reporte"><span>' + cantidadTexto({cantidad: d.cantidad, unidad: d.unidadVenta}) + ' ' + escapar(d.producto)
                    + etiquetaCortesia + extras + '</span><strong>' + dinero(d.importe) + '</strong></div>';
        });
        if (Number(pedido.costoEnvio || 0) > 0) {
            filas += '<div class="renglon-reporte"><span>Costo de envío</span><strong>' + dinero(pedido.costoEnvio) + '</strong></div>';
        }
        if (Number(pedido.descuento || 0) > 0) {
            const motivoDesc = pedido.motivoDescuento ? '<small>Motivo: ' + escapar(pedido.motivoDescuento) + '</small>' : '';
            filas += '<div class="renglon-reporte"><span>Descuento' + motivoDesc + '</span><strong>-' + dinero(pedido.descuento) + '</strong></div>';
        }
        const subtituloPartes = [];
        if (pedido.destino) subtituloPartes.push(pedido.destino);
        if (pedido.abiertoPor) subtituloPartes.push('Abrió ' + pedido.abiertoPor);
        if (enMemoria && enMemoria.metodoPago) subtituloPartes.push(formatearMetodoPago(enMemoria.metodoPago));
        subtituloPartes.push(dinero(pedido.total));

        const indice = reporte.periodos.indexOf(periodoAbierto);
        abrirModal('<div class="modal-header"><div><h2>Pedido ' + escapar(folio) + '</h2><p>' + escapar(subtituloPartes.join(' · ')) + '</p></div></div>'
                + '<div class="modal-body lista-reporte">' + filas + '</div>'
                + '<div class="modal-footer"><button class="btn secondary full" type="button" onclick="verPedidos(' + indice + ')">REGRESAR</button></div>');
    } catch (e) {
        mostrarAviso(e.message, true);
    }
}

function imprimirReporte() {
    if (!reporte) return;
    const r = reporte;
    const esUnDia = r.fechaInicio === r.fechaFin;
    const ahora = new Date();
    const hora = String(ahora.getHours()).padStart(2, '0') + ':' + String(ahora.getMinutes()).padStart(2, '0');
    const promedio = r.pedidosCobrados > 0 ? Number(r.totalVendido) / r.pedidosCobrados : 0;
    const comparar = r.totalAnterior != null;
    const nombreOrigen = {
        TODOS: 'Todas las ventas',
        COMEDOR: 'Solo comedor (mesas)',
        LLEVAR: 'Solo para llevar / WhatsApp',
        APPS: 'Solo plataformas (DiDi / Uber)'
    }[r.origen || 'TODOS'] || 'Todas las ventas';
    const tituloAgr = {DIA: 'Día', SEMANA: 'Semana', MES: 'Mes'}[r.agrupar] || 'Periodo';
    const totalNum = Number(r.totalVendido || 0);
    const lineaFecha = esUnDia
            ? 'Fecha: ' + fechaCorta(r.fechaInicio)
            : 'Periodo: ' + fechaCorta(r.fechaInicio) + ' al ' + fechaCorta(r.fechaFin);

    // Frases de resumen ejecutivo
    const notas = [];
    notas.push((esUnDia ? 'Total cobrado el ' + fechaCorta(r.fechaInicio) : 'Total cobrado del ' + fechaCorta(r.fechaInicio) + ' al ' + fechaCorta(r.fechaFin))
            + ': ' + dinero(r.totalVendido) + ' en ' + textoPedidos(r.pedidosCobrados)
            + ' (promedio de ' + dinero(promedio) + ' por cuenta).');
    if (r.pedidosSinCobrar > 0) {
        const montoPend = Number(r.totalSinCobrar || 0);
        notas.push('Pendientes de cobro: hay ' + textoPedidos(r.pedidosSinCobrar) + ' sin cobrar'
                + (montoPend > 0 ? ' por ' + dinero(montoPend) : '') + ' que aún no entran en este total.');
    }
    if (comparar) {
        const diff = totalNum - Number(r.totalAnterior);
        const ant = Number(r.totalAnterior);
        const pct = ant > 0 ? ' (' + (diff >= 0 ? '+' : '-') + (Math.abs(diff) / ant * 100).toFixed(1) + '%)' : '';
        const rangoAnt = r.inicioAnterior === r.finAnterior
                ? fechaCorta(r.inicioAnterior)
                : fechaCorta(r.inicioAnterior) + ' al ' + fechaCorta(r.finAnterior);
        notas.push('Comparación con periodo anterior (' + rangoAnt + ' · ' + dinero(ant) + '): '
                + (diff >= 0 ? 'incremento de ' : 'disminución de ') + dinero(Math.abs(diff)) + pct + '.');
    }
    if (r.periodos && r.periodos.length > 1) {
        const mejor = encontrarMejorPeriodo(r.periodos);
        if (mejor && Number(mejor.total) > 0) {
            notas.push('Mejor ' + tituloAgr.toLowerCase() + ' del periodo: ' + mejor.etiqueta
                    + ' con ' + dinero(mejor.total) + ' (' + textoPedidos(mejor.pedidos) + ').');
        }
    }
    if (r.productos && r.productos.length > 0) {
        const top = r.productos[0];
        notas.push('Producto con mayor venta: ' + top.nombre + ' (' + cantidadTexto(top) + ' · ' + dinero(top.importe) + ').');
    }

    // Tabla de desglose por periodo
    const filasPeriodos = (r.periodos || []).map(p =>
            '<tr><td>' + escapar(p.etiqueta) + '</td><td class="num">' + p.pedidos + '</td>'
            + (comparar ? '<td class="num">' + dinero(p.totalAnterior) + '</td>' : '')
            + '<td class="num"><strong>' + dinero(p.total) + '</strong></td></tr>'
    ).join('');

    // Tabla de productos más vendidos
    const filasProductos = (r.productos || []).map((p, i) => {
        const imp = Number(p.importe || 0);
        const pct = totalNum > 0 ? (imp / totalNum * 100).toFixed(1) + '%' : '0%';
        return '<tr><td class="num">' + (i + 1) + '</td><td>' + escapar(p.nombre) + '</td>'
                + '<td class="num">' + cantidadTexto(p) + '</td><td class="num">' + pct + '</td>'
                + '<td class="num"><strong>' + dinero(imp) + '</strong></td></tr>';
    }).join('') || '<tr><td colspan="5">Sin productos vendidos en el periodo.</td></tr>';

    // Tabla de desglose por método de pago
    let bloqueMetodos = '';
    if (r.porMetodoPago && r.porMetodoPago.length > 0) {
        const filasMetodos = r.porMetodoPago.map(m => {
            const imp = Number(m.total || 0);
            const pct = m.porcentaje != null ? Number(m.porcentaje).toFixed(1) + '%'
                    : (totalNum > 0 ? (imp / totalNum * 100).toFixed(1) + '%' : '0%');
            const etiqueta = m.etiqueta || formatearMetodoPago(m.clave);
            return '<tr><td>' + escapar(etiqueta) + '</td><td class="num">' + Number(m.pagos || 0) + '</td>'
                    + '<td class="num">' + pct + '</td><td class="num"><strong>' + dinero(imp) + '</strong></td></tr>';
        }).join('');
        bloqueMetodos = '<h3>Cómo te pagaron (métodos de pago)</h3>'
                + '<table class="tabla-oficial"><thead><tr><th>Método</th><th class="num">Pagos</th><th class="num">%</th><th class="num">Total</th></tr></thead>'
                + '<tbody>' + filasMetodos + '</tbody></table>';
    }

    // Tabla de ventas por canal
    let bloqueCanales = '';
    if (r.porOrigen && r.porOrigen.length > 0) {
        const filasOrigen = r.porOrigen.map(o => {
            const imp = Number(o.total || 0);
            const pct = totalNum > 0 ? (imp / totalNum * 100).toFixed(1) + '%' : '0%';
            return '<tr><td>' + escapar(o.nombre) + '</td><td class="num">' + o.pedidos + '</td>'
                    + '<td class="num">' + pct + '</td><td class="num"><strong>' + dinero(imp) + '</strong></td></tr>';
        }).join('');
        bloqueCanales = '<h3>Desglose por tipo de venta</h3>'
                + '<table class="tabla-oficial"><thead><tr><th>Tipo de venta</th><th class="num">Pedidos</th><th class="num">%</th><th class="num">Total</th></tr></thead>'
                + '<tbody>' + filasOrigen + '</tbody></table>';
    }

    // Bloque de control del turno en PDF
    let bloqueControl = '';
    if (r.controlTurno) {
        const ct = r.controlTurno;
        const sinInc = !(ct.pedidosCancelados || ct.detallesCancelados || ct.descuentosAplicados || ct.cortesiasAplicadas);
        if (sinInc) {
            bloqueControl = '<h3>Control del turno</h3>'
                    + '<p>Sin cancelaciones, descuentos ni cortesías registradas en este periodo.</p>';
        } else {
            bloqueControl = '<h3>Control del turno</h3>'
                    + '<table class="tabla-oficial"><thead><tr><th>Concepto</th><th class="num">Movimientos</th><th class="num">Monto</th></tr></thead><tbody>'
                    + '<tr><td>Pedidos cancelados</td><td class="num">' + Number(ct.pedidosCancelados || 0) + '</td><td class="num">' + dinero(ct.montoPedidosCancelados || 0) + '</td></tr>'
                    + '<tr><td>Platillos cancelados</td><td class="num">' + Number(ct.detallesCancelados || 0) + '</td><td class="num">' + dinero(ct.montoDetallesCancelados || 0) + '</td></tr>'
                    + '<tr><td>Descuentos aplicados</td><td class="num">' + Number(ct.descuentosAplicados || 0) + '</td><td class="num">' + dinero(ct.totalDescuentos || 0) + '</td></tr>'
                    + '<tr><td>Cortesías aplicadas</td><td class="num">' + Number(ct.cortesiasAplicadas || 0) + '</td><td class="num">' + dinero(ct.totalCortesias || 0) + '</td></tr>'
                    + '</tbody></table>';
        }
    }

    document.getElementById('documentoImpresion').innerHTML =
            '<header class="doc-membrete">'
            + '  <div class="doc-marca">'
            + '    <img src="assets/logo-mi-buen.png" alt="Taquería Mi Buen" width="54" height="54">'
            + '    <div><h1>TAQUERÍA MI BUEN</h1><p>Col. Campanario · Ciudad Obregón, Sonora</p></div>'
            + '  </div>'
            + '  <div class="doc-meta">'
            + '    <strong>REPORTE OFICIAL DE VENTAS</strong>'
            + '    <span>' + escapar(lineaFecha) + '</span>'
            + '    <span>Filtro: ' + escapar(nombreOrigen) + '</span>'
            + '    <span>Emitido: ' + fechaCorta(textoFecha(ahora)) + ' ' + hora + ' · Por: ' + escapar(document.body.dataset.usuario) + '</span>'
            + '  </div>'
            + '</header>'
            + '<table class="tabla-kpi-oficial"><tr>'
            + '  <td><span>Total vendido</span><strong>' + dinero(r.totalVendido) + '</strong></td>'
            + '  <td><span>Pedidos cobrados</span><strong>' + r.pedidosCobrados + '</strong></td>'
            + '  <td><span>Promedio por pedido</span><strong>' + dinero(promedio) + '</strong></td>'
            + (comparar ? '<td><span>Periodo anterior</span><strong>' + dinero(r.totalAnterior) + '</strong></td>' : '')
            + '</tr></table>'
            + '<div class="doc-resumen"><h3>Resumen ejecutivo</h3><ul>' + notas.map(n => '<li>' + escapar(n) + '</li>').join('') + '</ul></div>'
            + '<h3>Desglose por ' + tituloAgr.toLowerCase() + '</h3>'
            + '<table class="tabla-oficial"><thead><tr><th>' + tituloAgr + '</th><th class="num">Pedidos</th>'
            + (comparar ? '<th class="num">Anterior</th>' : '')
            + '<th class="num">Total vendido</th></tr></thead>'
            + '<tbody>' + filasPeriodos + '</tbody>'
            + '<tfoot><tr><td><strong>TOTAL DEL PERIODO</strong></td><td class="num"><strong>' + r.pedidosCobrados + '</strong></td>'
            + (comparar ? '<td class="num"><strong>' + dinero(r.totalAnterior) + '</strong></td>' : '')
            + '<td class="num"><strong>' + dinero(r.totalVendido) + '</strong></td></tr></tfoot></table>'
            + '<h3>Productos más vendidos</h3>'
            + '<table class="tabla-oficial"><thead><tr><th class="num">#</th><th>Producto</th><th class="num">Cantidad</th><th class="num">%</th><th class="num">Importe</th></tr></thead>'
            + '<tbody>' + filasProductos + '</tbody></table>'
            + bloqueMetodos
            + bloqueCanales
            + bloqueControl
            + '<footer class="doc-pie">'
            + '  <div class="doc-firma"><span>____________________________________</span><small>Nombre y firma del responsable</small></div>'
            + '  <small>Documento generado por Taquería Mi Buen · Punto de Venta</small>'
            + '</footer>';

    window.print();
}

// Al entrar: "Hoy" cargado automáticamente
document.getElementById('fechaInicio').max = textoFecha(new Date());
document.getElementById('fechaFin').max = textoFecha(new Date());
elegirRapido('HOY');
