<?php

// La sesion vive mientras la pagina este abierta: la cookie muere al cerrar el navegador
// y, si no llega ninguna peticion (el frontend envia un latido cada minuto), expira por inactividad.
const INACTIVIDAD_MAXIMA_S = 5 * 60;

function iniciarSesionSegura(): void
{
    if (session_status() === PHP_SESSION_ACTIVE) {
        return;
    }

    ini_set('session.gc_maxlifetime', (string) INACTIVIDAD_MAXIMA_S);
    session_name('pia_session');
    session_set_cookie_params([
        'lifetime' => 0,
        'httponly' => true,
        'secure' => ENTORNO === 'production',
        'samesite' => 'Lax',
        'path' => '/',
    ]);
    session_start();
}

function guardarUsuarioSesion(int $usuarioId): void
{
    session_regenerate_id(true);
    $_SESSION['usuario_id'] = $usuarioId;
    $_SESSION['ultimo_acceso'] = time();
}

function obtenerUsuarioSesion()
{
    if (empty($_SESSION['usuario_id'])) {
        return null;
    }
    if (time() - (int) ($_SESSION['ultimo_acceso'] ?? 0) > INACTIVIDAD_MAXIMA_S) {
        $_SESSION = [];
        return null;
    }
    $_SESSION['ultimo_acceso'] = time();

    $db = obtenerConexion();
    $stmt = $db->prepare('SELECT u.id, u.usuario, u.correo, u.nombre_mostrado, GROUP_CONCAT(r.nombre ORDER BY r.nombre) AS roles FROM usuarios u LEFT JOIN usuarios_roles ur ON ur.usuario_id = u.id LEFT JOIN roles r ON r.id = ur.rol_id WHERE u.id = :id AND u.activo = 1 GROUP BY u.id, u.usuario, u.correo, u.nombre_mostrado');
    $stmt->execute([':id' => $_SESSION['usuario_id']]);
    $usuario = $stmt->fetch();
    if (!$usuario) {
        $_SESSION = [];
        return null;
    }
    $usuario['roles'] = $usuario['roles'] ? explode(',', $usuario['roles']) : [];
    return $usuario;
}

function exigirUsuarioAutenticado()
{
    iniciarSesionSegura();
    $usuario = obtenerUsuarioSesion();
    if (!$usuario) {
        responderJSON(401, false, null, 'Debes iniciar sesion para modificar informacion.');
    }
    return $usuario;
}

function exigirAdministrador(): array
{
    $usuario = exigirUsuarioAutenticado();
    if (!in_array('admin', $usuario['roles'], true)) {
        responderJSON(403, false, null, 'No tienes permisos para modificar informacion.');
    }
    return $usuario;
}
