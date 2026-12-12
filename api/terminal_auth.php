<?php

// Verificación de Caddy (forward_auth) antes de abrir /terminal/ (contenedor pia-claude-1):
// solo pasa con una sesión de Tips vigente y rol admin. 204 = abrir; 401 = rechazar.

require_once __DIR__ . '/config.php';
require_once __DIR__ . '/sesion.php';

header('Cache-Control: no-store');
iniciarSesionSegura();
$usuario = obtenerUsuarioSesion();
session_write_close();

if ($usuario && in_array('admin', $usuario['roles'], true)) {
    http_response_code(204);
    exit;
}

http_response_code(401);
header('Content-Type: text/plain; charset=utf-8');
echo 'Inicia sesion en Tips para usar la terminal.';
