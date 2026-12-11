<?php

// Pase de un solo uso que emite la landing (smarteksoft.com/api/ir.php?app=tips) para entrar
// sin volver a escribir la clave. Se verifica la firma (PASE_SECRETO, solo en el .env del servidor),
// que sea para Tips, que no haya vencido y que no se haya usado antes (tabla pases_usados).
// Este archivo solo define funciones: lo usa api/auth.php (accion "pase").
const PASE_APP = 'tips';
const PASE_VIGENCIA_MAXIMA_S = 120;

function base64UrlDecodificar(string $texto): string
{
    return (string) base64_decode(strtr($texto, '-_', '+/'), true);
}

function base64UrlCodificar(string $bytes): string
{
    return rtrim(strtr(base64_encode($bytes), '+/', '-_'), '=');
}

// Devuelve ['n' => nonce, 'exp' => vencimiento] si el pase es auténtico y vigente; null si no.
function verificarPase(string $pase): ?array
{
    $secreto = (string) getenv('PASE_SECRETO');
    if (strlen($secreto) < 32 || $pase === '' || strlen($pase) > 512) {
        return null;
    }
    $partes = explode('.', $pase);
    if (count($partes) !== 2) {
        return null;
    }
    [$carga, $firma] = $partes;
    $esperada = base64UrlCodificar(hash_hmac('sha256', $carga, $secreto, true));
    if (!hash_equals($esperada, $firma)) {
        return null;
    }

    $datos = json_decode(base64UrlDecodificar($carga), true);
    if (!is_array($datos) || ($datos['app'] ?? '') !== PASE_APP) {
        return null;
    }
    $exp = (int) ($datos['exp'] ?? 0);
    $nonce = (string) ($datos['n'] ?? '');
    $ahora = time();
    if ($exp < $ahora || $exp > $ahora + PASE_VIGENCIA_MAXIMA_S || !preg_match('/^[a-f0-9]{32}$/', $nonce)) {
        return null;
    }
    return ['n' => $nonce, 'exp' => $exp];
}

// Registra el pase como usado. Devuelve false si ya se había usado.
function marcarPaseUsado(PDO $db, string $nonce, int $exp): bool
{
    $db->exec('CREATE TABLE IF NOT EXISTS pases_usados (
        nonce CHAR(32) NOT NULL,
        expira INT UNSIGNED NOT NULL,
        PRIMARY KEY (nonce)
    ) ENGINE=InnoDB DEFAULT CHARSET=ascii');

    try {
        $stmt = $db->prepare('INSERT INTO pases_usados (nonce, expira) VALUES (:nonce, :expira)');
        $stmt->execute([':nonce' => $nonce, ':expira' => $exp]);
    } catch (PDOException $e) {
        if ($e->getCode() === '23000') {
            return false;
        }
        throw $e;
    }

    $db->exec('DELETE FROM pases_usados WHERE expira < UNIX_TIMESTAMP() - 86400');
    return true;
}
