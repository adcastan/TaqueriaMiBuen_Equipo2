/*
 * reportes.js - Script de reportes.jsp (CU-09 Reporte de ventas).
 * Muestra un resumen claro en palabras para personas que no acostumbran leer graficas,
 * tarjetas de totales, grafica de barras solo cuando aplica (semana, mes o comparacion),
 * desglose tocable por periodo y lista de los platillos que mas dinero dejaron.
 * Equipo 2
 */

let reporte = null;        // ultimo reporte generado
let periodoAbierto = null; // periodo que se toco, para regresar a su lista de pedidos

// ---------- Fechas ----------

// Fecha local en aaaa-mm-dd.
function textoFecha(fecha) {
    const mes = String(fecha.getMonth() + 1).padStart(2, '0');
    const dia = String(fecha.getDate()).padStart(2, '0');
    return fecha.getFullYear() + '-' + mes + '-' + dia;
}

function fechaCorta(texto) {
    const p = texto.split('-');
    return p[2] + '/' + p[1] + '/' + p[0];
}

// Botones rapidos: Hoy, Esta semana (desde el lunes) y Este mes (desde el dia 1).
function elegirRapido(rapido) {
    const hoy = new Date();
    let inicio = new Date(hoy);
    if (rapido === 'SEMANA') {
        const dia = (hoy.getDay() + 6) % 7; // lunes = 0
        inicio.setDate(hoy.getDate() - dia);
        document.getElementById('agrupar').value = 'DIA';
    } else if (rapido === 'MES') {
        inicio = new Date(hoy.getFullYear(), hoy.getMonth(), 1);
        document.getElementById('agrupar').value = 'SEMANA';
    } else {
        document.getElementById('agrupar').value = 'DIA';
    }
    document.getElementById('fechaInicio').value = textoFecha(inicio);
    document.getElementById('fechaFin').value = textoFecha(hoy);
    document.querySelectorAll('.rapidos .chip').forEach(b => b.classList.toggle('on', b.dataset.rapido === rapido));
    document.getElementById('campoFechas').classList.remove('invalid');
}

// Si se escribe una fecha a mano ya no aplica el boton rapido.
function quitarRapido() {
    document.querySelectorAll('.rapidos .chip').forEach(b => b.classList.remove('on'));
    document.getElementById('campoFechas').classList.remove('invalid');
}

// ---------- Generar ----------

async function generarReporte() {
    const inicio = document.getElementById('fechaInicio').value;
    const fin = document.getElementById('fechaFin').value;
    const agrupar = document.getElementById('agrupar').value;
    const comparar = document.getElementById('comparar').checked;
    const hoy = textoFecha(new Date());
    if (!inicio || !fin || inicio > fin || fin > hoy) {
        document.getElementById('campoFechas').classList.add('invalid');
        mostrarAviso('El rango de fechas no es válido', true);
        return;
    }
    const boton = document.getElementById('btnGenerar');
    boton.disabled = true;
    try {
        reporte = await api('api/reportes/ventas?inicio=' + inicio + '&fin=' + fin
                + '&agrupar=' + agrupar + '&comparar=' + comparar);
        document.getElementById('toast').className = '';
        document.getElementById('btnImprimir').hidden = false;
        dibujarReporte();
    } catch (e) {
        document.getElementById('btnImprimir').hidden = true;
        if (e.estado === 400) {
            document.getElementById('campoFechas').classList.add('invalid');
            mostrarAviso(e.message, true);
        } else {
            // Flujo 2.2.8: error al consultar, se ofrece reintentar
            document.getElementById('reporte').innerHTML = '<div class="card empty"><strong>No se pudo generar el reporte. Intenta de nuevo.</strong>'
                    + '<button class="btn primary" type="button" onclick="generarReporte()">REINTENTAR</button></div>';
        }
    } finally {
        boton.disabled = false;
    }
}

function dibujarReporte() {
    const r = reporte;
    // Flujo 2.2.6: pedidos que no se han cobrado no cuentan en el total
    document.getElementById('avisoReporte').innerHTML = r.pedidosSinCobrar > 0
            ? '<div class="aviso-reporte">Hay ' + r.pedidosSinCobrar + (r.pedidosSinCobrar === 1 ? ' pedido' : ' pedidos')
              + ' sin cobrar en este periodo; todavía no cuentan en el total.</div>'
            : '';

    const sinVentas = r.pedidosCobrados === 0;
    const promedio = r.pedidosCobrados > 0 ? Number(r.totalVendido) / r.pedidosCobrados : 0;
    const comparar = r.totalAnterior != null;
    const vsTexto = !comparar ? '' : ' vs. ' + fechaCorta(r.inicioAnterior) + ' a ' + fechaCorta(r.finAnterior);

    let html = '<div class="reporte-izq">';

    // 1. Tres tarjetas grandes y faciles de leer
    html += '<div class="tarjetas-reporte">'
            + tarjeta('Total vendido', dinero(r.totalVendido), cambioDinero(r.totalVendido, r.totalAnterior, vsTexto))
            + tarjeta('Pedidos cobrados', String(r.pedidosCobrados), cambioPedidos(r.pedidosCobrados, r.pedidosAnterior, vsTexto))
            + tarjeta('Promedio por pedido', dinero(promedio),
                    r.pedidosCobrados > 0 ? '<small>Lo que gastó en promedio cada cliente</small>' : '<small>Sin pedidos cobrados</small>')
            + '</div>';

    if (sinVentas) {
        html += '<div class="card empty"><strong>No hay ventas registradas en este periodo</strong>'
                + 'Prueba eligiendo «Esta semana», «Este mes» u otro rango de fechas.</div>';
    } else {
        // 2. Explicacion en palabras claras (para quien no acostumbra leer graficas)
        html += resumenEnPalabrasHtml(r, promedio);

        // 3. Grafica de barras SOLO cuando hay varios periodos (semana/mes/varios dias) o se compara
        const mostrarGrafica = (r.periodos && r.periodos.length > 1) || comparar;
        if (mostrarGrafica) {
            html += graficaHtml(r);
        }

        // 4. Desglose simple en lista (siempre legible y tocable para ver los pedidos)
        html += desglosePeriodosHtml(r);
    }

    html += '</div>' + productosHtml(r.productos, Number(r.totalVendido));
    document.getElementById('reporte').innerHTML = html;
}

function tarjeta(titulo, valor, detalle) {
    return '<div class="card tarjeta-reporte"><span>' + titulo + '</span><strong>' + valor + '</strong>' + detalle + '</div>';
}

// Explica con frases sencillas cuanto se vendio, cual fue el mejor periodo,
// el platillo estrella y como salio contra el periodo anterior.
function resumenEnPalabrasHtml(r, promedio) {
    const esUnSoloDia = r.fechaInicio === r.fechaFin;
    const periodoTexto = esUnSoloDia
            ? 'El ' + fechaCorta(r.fechaInicio)
            : 'Del ' + fechaCorta(r.fechaInicio) + ' al ' + fechaCorta(r.fechaFin);

    const puntos = [];

    // Resumen principal
    puntos.push(periodoTexto + ' vendiste <strong>' + dinero(r.totalVendido) + '</strong> en <strong>'
            + r.pedidosCobrados + (r.pedidosCobrados === 1 ? ' pedido cobrado' : ' pedidos cobrados')
            + '</strong> (en promedio <strong>' + dinero(promedio) + '</strong> por pedido).');

    // Comparacion contra periodo anterior en palabras claras
    if (r.totalAnterior != null) {
        const diff = Number(r.totalVendido) - Number(r.totalAnterior);
        const ant = Number(r.totalAnterior);
        const rangoAnt = fechaCorta(r.inicioAnterior) + ' al ' + fechaCorta(r.finAnterior);
        if (diff > 0) {
            const pct = ant > 0 ? ' (' + (diff / ant * 100).toFixed(1) + '% más)' : '';
            puntos.push('<span class="texto-sube">Subieron tus ventas:</span> vendiste <strong>' + dinero(diff)
                    + ' más</strong> que del ' + rangoAnt + pct + '.');
        } else if (diff < 0) {
            const pct = ant > 0 ? ' (' + (Math.abs(diff) / ant * 100).toFixed(1) + '% menos)' : '';
            puntos.push('<span class="texto-baja">Bajaron tus ventas:</span> vendiste <strong>' + dinero(Math.abs(diff))
                    + ' menos</strong> que del ' + rangoAnt + pct + '.');
        } else {
            puntos.push('Vendiste exactamente lo mismo que del ' + rangoAnt + '.');
        }
    }

    // Mejor dia / semana / mes (solo cuando hay mas de un periodo)
    if (r.periodos && r.periodos.length > 1) {
        const mejor = encontrarMejorPeriodo(r.periodos);
        if (mejor && Number(mejor.total) > 0) {
            const nombreUnidad = {DIA: 'Tu mejor día', SEMANA: 'Tu mejor semana', MES: 'Tu mejor mes'}[r.agrupar] || 'Tu mejor periodo';
            puntos.push(nombreUnidad + ' fue <strong>' + escapar(mejor.etiqueta) + '</strong> con <strong>'
                    + dinero(mejor.total) + '</strong> (' + mejor.pedidos
                    + (mejor.pedidos === 1 ? ' pedido' : ' pedidos') + ').');
        }
        const sinVenta = r.periodos.filter(p => Number(p.total) === 0).length;
        if (sinVenta > 0) {
            const palabra = {DIA: sinVenta === 1 ? 'día' : 'días', SEMANA: sinVenta === 1 ? 'semana' : 'semanas', MES: sinVenta === 1 ? 'mes' : 'meses'}[r.agrupar];
            puntos.push('Hubo <strong>' + sinVenta + ' ' + palabra + '</strong> sin ventas registradas en este periodo.');
        }
    }

    // Producto que mas dinero dejo
    if (r.productos && r.productos.length > 0) {
        const top = r.productos[0];
        puntos.push('Lo que más dinero te dejó fue <strong>' + escapar(top.nombre) + '</strong>: se vendieron <strong>'
                + cantidadTexto(top) + '</strong> por un total de <strong>' + dinero(top.importe) + '</strong>.');
    }

    return '<section class="card resumen-claro">'
            + '<h2>Resumen claro de tus ventas</h2>'
            + '<ul>' + puntos.map(t => '<li>' + t + '</li>').join('') + '</ul>'
            + '</section>';
}

function encontrarMejorPeriodo(periodos) {
    let mejor = null;
    for (const p of periodos) {
        if (!mejor || Number(p.total) > Number(mejor.total)) {
            mejor = p;
        }
    }
    return mejor;
}

// Cuanto subio o bajo contra el periodo anterior
function cambioDinero(actual, anterior, vsTexto) {
    if (anterior == null) return '';
    const diferencia = Number(actual) - Number(anterior);
    const porcentaje = Number(anterior) > 0 ? ' (' + Math.abs(diferencia / Number(anterior) * 100).toFixed(1) + '%)' : '';
    return flecha(diferencia) + dinero(Math.abs(diferencia)) + porcentaje + vsTexto + '</small>';
}

function cambioPedidos(actual, anterior, vsTexto) {
    if (anterior == null) return '';
    const diferencia = actual - anterior;
    return flecha(diferencia) + Math.abs(diferencia) + (Math.abs(diferencia) === 1 ? ' pedido' : ' pedidos') + vsTexto + '</small>';
}

function flecha(diferencia) {
    if (diferencia > 0) return '<small class="sube">▲ ';
    if (diferencia < 0) return '<small class="baja">▼ ';
    return '<small>= ';
}

// Grafica de barras legible: con scroll horizontal si hay muchos dias para que nunca se encimen los textos.
function graficaHtml(r) {
    const comparar = r.totalAnterior != null;
    let maximo = 0;
    r.periodos.forEach(p => {
        maximo = Math.max(maximo, Number(p.total), comparar ? Number(p.totalAnterior) : 0);
    });
    const mejor = r.periodos.length > 1 ? encontrarMejorPeriodo(r.periodos) : null;
    const titulo = {DIA: 'Ventas por día', SEMANA: 'Ventas por semana', MES: 'Ventas por mes'}[r.agrupar];
    const minAncho = comparar ? 92 : 76;

    let columnas = '';
    r.periodos.forEach((p, i) => {
        const alto = maximo > 0 ? Math.round(Number(p.total) / maximo * 100) : 0;
        const esMejor = mejor && p === mejor && Number(p.total) > 0;
        let barras = '';
        if (comparar) {
            const altoAnterior = maximo > 0 ? Math.round(Number(p.totalAnterior) / maximo * 100) : 0;
            barras += '<div class="barra anterior" style="height:' + altoAnterior + '%" title="Periodo anterior: ' + dinero(p.totalAnterior) + '"></div>';
        }
        barras += '<div class="barra' + (esMejor ? ' mejor' : '') + '" style="height:' + alto + '%"></div>';

        columnas += '<button class="columna-wrap" type="button" style="min-width:' + minAncho + 'px" onclick="verPedidos(' + i + ')" '
                + 'title="' + escapar(p.etiqueta) + ': ' + dinero(p.total) + ' (' + p.pedidos + ' pedidos)">'
                + '  <span class="monto">' + dineroCorto(p.total) + '</span>'
                + '  <div class="barras">' + barras + '</div>'
                + '  <span class="etiqueta-col">' + escapar(p.etiqueta) + (esMejor ? ' ★' : '') + '</span>'
                + '</button>';
    });

    const leyenda = comparar
            ? '<span class="cuadro anterior"></span> Periodo anterior &nbsp; <span class="cuadro"></span> Periodo actual · '
            : '';
    return '<section class="card grafica-reporte">'
            + '<div class="grafica-cabeza"><h2>' + titulo + '</h2>'
            + '<small>Toca cualquier barra para ver los pedidos cobrados</small></div>'
            + '<div class="grafica-scroll"><div class="grafica">' + columnas + '</div></div>'
            + '<small class="leyenda">' + leyenda + 'La estrella (★) marca tu mejor periodo.</small>'
            + '</section>';
}

// Desglose en lista sencilla para quienes prefieren leer renglones en vez de grafica
function desglosePeriodosHtml(r) {
    const comparar = r.totalAnterior != null;
    const mejor = r.periodos.length > 1 ? encontrarMejorPeriodo(r.periodos) : null;
    const titulo = r.periodos.length === 1
            ? 'Pedidos cobrados del día'
            : {DIA: 'Detalle día por día', SEMANA: 'Detalle semana por semana', MES: 'Detalle mes por mes'}[r.agrupar];

    const filas = r.periodos.map((p, i) => {
        const esMejor = mejor && p === mejor && Number(p.total) > 0;
        const badgeMejor = esMejor ? ' <span class="pill green">Mejor</span>' : '';
        const anteriorTxt = comparar ? ' · Antes: ' + dinero(p.totalAnterior) : '';
        return '<button class="renglon-reporte" type="button" onclick="verPedidos(' + i + ')">'
                + '<span><strong>' + escapar(p.etiqueta) + badgeMejor + '</strong>'
                + '<small>' + p.pedidos + (p.pedidos === 1 ? ' pedido cobrado' : ' pedidos cobrados') + anteriorTxt + '</small></span>'
                + '<span class="monto-renglon"><strong>' + dinero(p.total) + '</strong><small>Ver pedidos ›</small></span>'
                + '</button>';
    }).join('');

    return '<section class="card desglose-reporte">'
            + '<h2>' + titulo + '</h2>'
            + '<div class="lista-desglose">' + filas + '</div>'
            + '</section>';
}

// numeros sin centavos para que quepa arriba de la barra.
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
                + '  <small>' + cantidadTexto(p) + (pct > 0 ? ' · ' + pct + '% de tus ventas' : '') + '</small>'
                + '</div>'
                + '<strong class="prod-rep-monto">' + dinero(importe) + '</strong>'
                + '</li>';
    });
    if (!filas) {
        filas = '<li class="vacio">Sin productos vendidos en este periodo</li>';
    }
    return '<section class="card productos-reporte">'
            + '<h2>Lo que más se vendió <small>(ordenado por dinero)</small></h2>'
            + '<ol>' + filas + '</ol>'
            + '</section>';
}

// pzs o kgs
function cantidadTexto(p) {
    if (p.unidad === 'KILO') {
        return Number(p.cantidad).toLocaleString('es-MX', {maximumFractionDigits: 3}) + ' kg';
    }
    const piezas = Math.round(Number(p.cantidad));
    return piezas + (piezas === 1 ? ' pza' : ' pzas');
}

// ---------- Detalle de un periodo ----------

async function verPedidos(indice) {
    periodoAbierto = reporte.periodos[indice];
    try {
        const pedidos = await api('api/reportes/ventas/pedidos?inicio=' + periodoAbierto.inicio + '&fin=' + periodoAbierto.fin);
        let filas = '';
        pedidos.forEach(p => {
            filas += '<button class="renglon-reporte" type="button" onclick="verPedido(' + p.idPedido + ', \'' + escapar(p.folio) + '\')">'
                    + '<span><strong>' + escapar(p.folio) + '</strong><small>' + escapar(p.fecha) + ' · ' + escapar(p.tipo) + '</small></span>'
                    + '<strong>' + dinero(p.total) + '</strong></button>';
        });
        if (!filas) {
            filas = '<div class="empty">No hubo pedidos cobrados en este periodo</div>';
        }
        abrirModal('<div class="modal-header"><div><h2>Pedidos cobrados</h2><p>' + escapar(periodoAbierto.etiqueta) + ' · ' + dinero(periodoAbierto.total) + '</p></div></div>'
                + '<div class="modal-body lista-reporte">' + filas + '</div>'
                + '<div class="modal-footer"><button class="btn secondary full" type="button" onclick="cerrarModal()">REGRESAR</button></div>');
    } catch (e) {
        mostrarAviso(e.message, true);
    }
}

// Productos de un pedido: se usa la ruta de pedidos que ya existe.
async function verPedido(idPedido, folio) {
    try {
        const pedido = await api('api/pedidos?id=' + idPedido);
        let filas = '';
        pedido.detalles.forEach(d => {
            // Los productos cancelados no se cobraron, no se muestran.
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

// ---------- Imprimir ----------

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

// Al entrar: "Hoy" seleccionado y genera el reporte automatico
document.getElementById('fechaInicio').max = textoFecha(new Date());
document.getElementById('fechaFin').max = textoFecha(new Date());
elegirRapido('HOY');
generarReporte();
