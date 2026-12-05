<%@page contentType="text/html" pageEncoding="UTF-8"%>
<%--
Inicio de sesión con PIN.
Manda POST /login al LoginServlet.
Si el PIN es correcto el servlet guarda el usuario en la sesión
y nos dice a qué pantalla entrar según el rol.
--%>
<!DOCTYPE html>
<html lang="es-MX">
    <head>
        <meta charset="UTF-8">
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <title>Iniciar sesión - Taquería Mi Buen</title>
        <link rel="icon" href="assets/logo-mi-buen.png" type="image/png">
        <link rel="stylesheet" href="estilos.css?v=9">
    </head>
    <body>
        <main class="login-pagina">
            <section class="card login-tarjeta">
                <%-- Logo y nombre de la taquería --%>
                <div class="login-marca">
                    <img class="login-logo" src="assets/logo-mi-buen.png" alt="Taquería Mi Buen" width="120" height="123">
                    <strong>Taquería Mi Buen</strong>
                </div>
                <h1>Iniciar sesión</h1>
                <p class="muted">Toca tu PIN de 4 dígitos.</p>

                <form id="formLogin" onsubmit="iniciarSesion(); return false;">
                    <div class="field">
                        <label for="pin" class="sr-only">PIN</label>
                        <input id="pin" class="pin-oculto" type="password" inputmode="none" maxlength="4" autocomplete="off">
                        <div class="pin-puntos login-pin-puntos" id="pinPuntos" aria-hidden="true">
                            <span></span><span></span><span></span><span></span>
                        </div>
                    </div>
                    <div class="login-teclado" id="teclado"></div>
                    <button class="btn primary full" type="submit" id="btnEntrar">ENTRAR</button>
                </form>
            </section>
        </main>
        <div id="toast" role="status" aria-live="polite"></div>

        <script src="js/comun.js?v=9"></script>
        <script>
                    // Teclado numérico en pantalla para usarlo desde la tablet o computadora.
                    const teclas = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'Borrar', '0', 'Limpiar'];
                    const campoPin = document.getElementById('pin');
                    const puntosPin = document.querySelectorAll('#pinPuntos span');
                    let enviandoLogin = false;

                    document.getElementById('teclado').innerHTML = teclas
                            .map(t => '<button type="button" class="btn secondary" data-tecla="' + t + '">' + t + '</button>')
                            .join('');

                    function actualizarPuntos() {
                        const largo = campoPin.value.length;
                        puntosPin.forEach((punto, idx) => punto.classList.toggle('lleno', idx < largo));
                    }

                    function agregarDigito(digito) {
                        if (enviandoLogin || campoPin.value.length >= 4) {
                            return;
                        }
                        campoPin.value += digito;
                        actualizarPuntos();
                        if (campoPin.value.length === 4) {
                            setTimeout(() => iniciarSesion(), 120);
                        }
                    }

                    function borrarDigito() {
                        if (enviandoLogin) return;
                        campoPin.value = campoPin.value.slice(0, -1);
                        actualizarPuntos();
                    }

                    function limpiarPin() {
                        if (enviandoLogin) return;
                        campoPin.value = '';
                        actualizarPuntos();
                    }

                    document.getElementById('teclado').addEventListener('click', evento => {
                        const tecla = evento.target.dataset.tecla;
                        if (!tecla) return;
                        if (tecla === 'Borrar') {
                            borrarDigito();
                        } else if (tecla === 'Limpiar') {
                            limpiarPin();
                        } else {
                            agregarDigito(tecla);
                        }
                    });

                    // Soporte completo para teclado físico sin levantar el teclado táctil en tablets
                    document.addEventListener('keydown', evento => {
                        if (evento.ctrlKey || evento.metaKey || evento.altKey) return;
                        if (evento.key >= '0' && evento.key <= '9') {
                            evento.preventDefault();
                            agregarDigito(evento.key);
                        } else if (evento.key === 'Backspace') {
                            evento.preventDefault();
                            borrarDigito();
                        } else if (evento.key === 'Escape') {
                            evento.preventDefault();
                            limpiarPin();
                        } else if (evento.key === 'Enter') {
                            evento.preventDefault();
                            iniciarSesion();
                        }
                    });

                    campoPin.addEventListener('input', () => {
                        campoPin.value = campoPin.value.replace(/\D/g, '').slice(0, 4);
                        actualizarPuntos();
                        if (campoPin.value.length === 4) {
                            setTimeout(() => iniciarSesion(), 120);
                        }
                    });

                    // Manda el PIN al LoginServlet
                    async function iniciarSesion() {
                        if (enviandoLogin) return;
                        const pin = campoPin.value.trim();
                        if (pin.length < 4) {
                            mostrarAviso('El PIN debe tener 4 dígitos', true);
                            return;
                        }
                        enviandoLogin = true;
                        const boton = document.getElementById('btnEntrar');
                        boton.disabled = true;
                        try {
                            const respuesta = await fetch('login', {
                                method: 'POST',
                                headers: {'Content-Type': 'application/json'},
                                body: JSON.stringify({pin: pin})
                            });
                            let datos = null;
                            try {
                                datos = await respuesta.json();
                            } catch (err) {
                                datos = {error: 'El servidor contestó algo inesperado (' + respuesta.status + ')'};
                            }
                            if (!respuesta.ok) {
                                throw new Error((datos && datos.error) || 'No se pudo iniciar sesión');
                            }
                            window.location.href = datos.inicio;
                        } catch (e) {
                            mostrarAviso(e.message || 'Sin conexión con el servidor. Intenta de nuevo.', true);
                            campoPin.value = '';
                            actualizarPuntos();
                            boton.disabled = false;
                            enviandoLogin = false;
                        }
                    }
        </script>
    </body>
</html>
