/*
 * reportes.js - Script de reportes.jsp (CU-09 Reporte de ventas).
 * Todos los filtros actualizan al instante. Diseno compacto para minimizar scroll:
 * tarjetas directas, resumen en palabras claras, grafica o lista con interruptor
 * (solo cuando hay varios periodos o comparativa), platillos estrella y desglose por tipo de venta.
 * Equipo 2
 */

let reporte = null;
let periodoAbierto = null;
let vistaDetalle = 'GRAFICA'; // 'GRAFICA' o 'LISTA'
let peticionActual = 0;       // evita respuestas atrasadas si el usuario cambia rapido de filtro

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

function marcarChip(clave) {
    document.querySelectorAll('.rapidos .chip').forEach(b => b.classList.toggle('on', b.dataset.rapido === clave));
}

// Un solo toque cambia fechas, ajusta agrupacion inteligente y genera el reporte al instante.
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
        // Si apenas van pocos dias del mes se ve mejor por dia; si van mas de 10 dias, por semana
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
    document.getElementById('avisoReporte').innerHTML = r.pedidosSinCobrar > 0
            ? '<div class="aviso-reporte">Hay ' + r.pedidosSinCobrar + (r.pedidosSinCobrar === 1 ? ' pedido' : ' pedidos')
              + ' sin cobrar en este periodo; todavía no entran en el total.</div>'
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
        // 2. Explicacion directa en palabras
        html += resumenEnPalabrasHtml(r, promedio);

        // 3. Un solo bloque visual (sin duplicar grafica + lista)
        const mostrarGrafica = (r.periodos && r.periodos.length > 1) || comparar;
        if (!mostrarGrafica) {
            // Un solo dia sin comparacion: boton directo para ver los pedidos del dia, sin grafica innecesaria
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

    html += '</div><div class="reporte-der">'
            + productosHtml(r.productos, Number(r.totalVendido))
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
            + ' en <strong>' + r.pedidosCobrados + (r.pedidosCobrados === 1 ? ' pedido' : ' pedidos')
            + '</strong> (promedio de <strong>' + dinero(promedio) + '</strong> por cuenta).');

    if (r.totalAnterior != null) {
        const diff = Number(r.totalVendido) - Number(r.totalAnterior);
        const ant = Number(r.totalAnterior);
        const rangoAnt = fechaCorta(r.inicioAnterior) + ' al ' + fechaCorta(r.finAnterior);
        if (diff > 0) {
            const pct = ant > 0 ? ' (+' + (diff / ant * 100).toFixed(1) + '%)' : '';
            puntos.push('<span class="texto-sube">Subieron tus ventas:</span> <strong>' + dinero(diff) + ' más</strong> que del ' + rangoAnt + pct + '.');
        } else if (diff < 0) {
            const pct = ant > 0 ? ' (-' + (Math.abs(diff) / ant * 100).toFixed(1) + '%)' : '';
            puntos.push('<span class="texto-baja">Bajaron tus ventas:</span> <strong>' + dinero(Math.abs(diff)) + ' menos</strong> que del ' + rangoAnt + pct + '.');
        } else {
            puntos.push('Vendiste lo mismo que del ' + rangoAnt + '.');
        }
    }

    if (r.periodos && r.periodos.length > 1) {
        const mejor = encontrarMejorPeriodo(r.periodos);
        if (mejor && Number(mejor.total) > 0) {
            const etiqueta = {DIA: 'Tu mejor día', SEMANA: 'Tu mejor semana', MES: 'Tu mejor mes'}[r.agrupar] || 'Tu mejor periodo';
            puntos.push(etiqueta + ' fue <strong>' + escapar(mejor.etiqueta) + '</strong> con <strong>'
                    + dinero(mejor.total) + '</strong> (' + mejor.pedidos + ' pedidos).');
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

// Tarjeta con interruptor Grafica / Lista en el mismo lugar para evitar scroll largo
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
                    + '<small>' + p.pedidos + (p.pedidos === 1 ? ' pedido' : ' pedidos') + antTxt + '</small></span>'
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
                    + 'title="' + escapar(p.etiqueta) + ': ' + dinero(p.total) + ' (' + p.pedidos + ' pedidos)">'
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
    return flecha(diff) + Math.abs(diff) + (Math.abs(diff) === 1 ? ' pedido' : ' pedidos') + '</small>';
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
    productos.forEach((p, i) => {
        const importe = Number(p.importe || 0);
        const pct = totalVendido > 0 ? Math.round(importe / totalVendido * 100) : 0;
        filas += '<li>'
                + '<div class="prod-rep-info">'
                + '  <strong>' + (i + 1) + '. ' + escapar(p.nombre) + '</strong>'
                + '  <small>' + cantidadTexto(p) + (pct > 0 ? ' · ' + pct + '%' : '') + '</small>'
                + '</div>'
                + '<strong class="prod-rep-monto">' + dinero(importe) + '</strong>'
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

// Desglose sencillo: cuanto entro por comedor, para llevar y apps
function origenesHtml(r) {
    if (!r.porOrigen || r.porOrigen.length === 0 || (r.origen && r.origen !== 'TODOS')) {
        return '';
    }
    const total = Number(r.totalVendido || 0);
    const filas = r.porOrigen.map(o => {
        const pct = total > 0 ? Math.round(Number(o.total) / total * 100) : 0;
        return '<li>'
                + '<div class="prod-rep-info"><strong>' + escapar(o.nombre) + '</strong>'
                + '<small>' + o.pedidos + (o.pedidos === 1 ? ' pedido' : ' pedidos') + ' · ' + pct + '%</small></div>'
                + '<strong class="prod-rep-monto">' + dinero(o.total) + '</strong>'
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
        const pedidos = await api('api/reportes/ventas/pedidos?inicio=' + periodoAbierto.inicio
                + '&fin=' + periodoAbierto.fin + '&origen=' + origen);
        let filas = pedidos.map(p =>
            '<button class="renglon-reporte" type="button" onclick="verPedido(' + p.idPedido + ', \'' + escapar(p.folio) + '\')">'
            + '<span><strong>' + escapar(p.folio) + '</strong><small>' + escapar(p.fecha) + ' · ' + escapar(p.tipo) + '</small></span>'
            + '<strong>' + dinero(p.total) + '</strong></button>'
        ).join('');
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

async function verPedido(idPedido, folio) {
    try {
        const pedido = await api('api/pedidos?id=' + idPedido);
        let filas = '';
        pedido.detalles.forEach(d => {
            if (d.estado === 'CANCELADO') return;
            filas += '<div class="renglon-reporte"><span>' + cantidadTexto({cantidad: d.cantidad, unidad: d.unidadVenta}) + ' ' + escapar(d.producto)
                    + (d.cortesia ? ' <small>(cortesía)</small>' : '') + '</span><strong>' + dinero(d.importe) + '</strong></div>';
        });
        const indice = reporte.periodos.indexOf(periodoAbierto);
        abrirModal('<div class="modal-header"><div><h2>Pedido ' + escapar(folio) + '</h2><p>' + escapar(pedido.destino || '') + ' · ' + dinero(pedido.total) + '</p></div></div>'
                + '<div class="modal-body lista-reporte">' + filas + '</div>'
                + '<div class="modal-footer"><button class="btn secondary full" type="button" onclick="verPedidos(' + indice + ')">REGRESAR</button></div>');
    } catch (e) {
        mostrarAviso(e.message, true);
    }
}

function imprimirReporte() {
    if (!reporte) return;
    const ahora = new Date();
    const hora = String(ahora.getHours()).padStart(2, '0') + ':' + String(ahora.getMinutes()).padStart(2, '0');
    document.getElementById('encabezadoImpresion').innerHTML = '<h1>Taquería Mi Buen</h1>'
            + '<p>Reporte de ventas del ' + fechaCorta(reporte.fechaInicio) + ' al ' + fechaCorta(reporte.fechaFin) + '</p>'
            + '<p>Generado el ' + fechaCorta(textoFecha(ahora)) + ' a las ' + hora
            + ' por ' + escapar(document.body.dataset.usuario) + '</p>';
    window.print();
}

// Al entrar: "Hoy" cargado automaticamente
document.getElementById('fechaInicio').max = textoFecha(new Date());
document.getElementById('fechaFin').max = textoFecha(new Date());
elegirRapido('HOY');
