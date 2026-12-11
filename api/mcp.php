<?php

// Conector MCP de Tips ("segundo cerebro"): Claude (Claude Code y claude.ai) consulta,
// guarda y corrige tips por aquí. Transporte HTTP de MCP (JSON-RPC 2.0 por POST, respuesta JSON, sin SSE).
// Acceso: cabecera "Authorization: Bearer <llave>" (MCP_TOKEN o MCP_TOKEN_WEB, solo en el .env del servidor,
// en la configuración local de Claude Code y en el conector de claude.ai). No hay herramienta para borrar; corregir guarda la versión anterior.
// Red de seguridad: todo lo que sale se pasa por ocultarSecretos() y no se guarda contenido con claves.

require_once __DIR__ . '/config.php';

const MCP_VERSIONES = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const MCP_MAX_CONTENIDO = 60000;

header('Cache-Control: no-store');

// ------------------------------------------------------------------ acceso

$metodoHttp = $_SERVER['REQUEST_METHOD'] ?? 'GET';
if ($metodoHttp !== 'POST') {
    header('Allow: POST');
    http_response_code(405);
    exit;
}

// Evita que una página web abierta en el navegador hable con el conector.
$origen = $_SERVER['HTTP_ORIGIN'] ?? '';
if ($origen !== '' && !in_array($origen, ['https://tips.smarteksoft.com', 'https://claude.ai'], true)) {
    http_response_code(403);
    exit;
}

// Una llave por cliente para poder revocarlas por separado: MCP_TOKEN (Claude Code) y MCP_TOKEN_WEB (claude.ai).
$tokensServidor = array_values(array_filter(
    [(string) getenv('MCP_TOKEN'), (string) getenv('MCP_TOKEN_WEB')],
    static fn ($t) => strlen($t) >= 32
));
if (!$tokensServidor) {
    http_response_code(503);
    exit;
}
$cabeceras = function_exists('getallheaders') ? array_change_key_case(getallheaders(), CASE_LOWER) : [];
$autorizacion = (string) ($cabeceras['authorization'] ?? $_SERVER['HTTP_AUTHORIZATION'] ?? '');
$tokenCliente = preg_match('/^Bearer\s+(\S+)$/i', $autorizacion, $m) ? $m[1] : '';
$valido = false;
foreach ($tokensServidor as $t) {
    $valido = hash_equals($t, $tokenCliente) || $valido;
}
if ($tokenCliente === '' || !$valido) {
    header('WWW-Authenticate: Bearer');
    http_response_code(401);
    exit;
}

// ------------------------------------------------------------------ JSON-RPC

$peticion = json_decode((string) file_get_contents('php://input'), true);
if (!is_array($peticion) || array_is_list($peticion)) {
    rpcResponder(null, null, ['code' => -32600, 'message' => 'Peticion JSON-RPC no valida.']);
}

$id = $peticion['id'] ?? null;
$metodo = (string) ($peticion['method'] ?? '');
$params = is_array($peticion['params'] ?? null) ? $peticion['params'] : [];

// Notificaciones (sin id): se aceptan sin respuesta.
if (!array_key_exists('id', $peticion)) {
    http_response_code(202);
    exit;
}

try {
    switch ($metodo) {
        case 'initialize':
            $pedida = (string) ($params['protocolVersion'] ?? '');
            rpcResponder($id, [
                'protocolVersion' => in_array($pedida, MCP_VERSIONES, true) ? $pedida : MCP_VERSIONES[0],
                'capabilities' => ['tools' => ['listChanged' => false]],
                'serverInfo' => ['name' => 'tips-smarteksoft', 'title' => 'Tips · SmartekSoft', 'version' => '1.0.0'],
                'instructions' => 'Base de conocimiento personal de tips técnicos (Markdown) del usuario. '
                    . 'Para responder preguntas técnicas, busca primero con buscar_tips y lee los tips relevantes con leer_tip; '
                    . 'basa la respuesta en ellos y cita el nombre e id de cada tip usado. Si no hay tips sobre el tema, dilo. '
                    . 'Usa guardar_tip o corregir_tip solo cuando el usuario lo pida o lo apruebe, mostrando antes el texto. '
                    . 'Nunca guardes contraseñas, llaves ni tokens en un tip.',
            ]);
        case 'ping':
            rpcResponder($id, new stdClass());
        case 'tools/list':
            rpcResponder($id, ['tools' => definicionHerramientas()]);
        case 'tools/call':
            rpcResponder($id, llamarHerramienta((string) ($params['name'] ?? ''), is_array($params['arguments'] ?? null) ? $params['arguments'] : []));
        default:
            rpcResponder($id, null, ['code' => -32601, 'message' => 'Metodo no soportado: ' . $metodo]);
    }
} catch (PDOException $e) {
    error_log('Tips MCP DB Error: ' . $e->getMessage());
    rpcResponder($id, null, ['code' => -32603, 'message' => 'Error interno del servidor.']);
}

function rpcResponder($id, $resultado, ?array $error = null): void
{
    http_response_code(200);
    header('Content-Type: application/json; charset=utf-8');
    $respuesta = ['jsonrpc' => '2.0', 'id' => $id];
    if ($error !== null) {
        $respuesta['error'] = $error;
    } else {
        $respuesta['result'] = $resultado;
    }
    echo json_encode($respuesta, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

// ------------------------------------------------------------------ herramientas

function definicionHerramientas(): array
{
    $soloLectura = ['readOnlyHint' => true, 'destructiveHint' => false, 'idempotentHint' => true, 'openWorldHint' => false];
    return [
        [
            'name' => 'buscar_tips',
            'title' => 'Buscar tips',
            'description' => 'Busca en los tips del usuario por palabras (sin importar tildes ni mayúsculas) en el título y el contenido. Devuelve id, título, categoría y un fragmento. Úsalo antes de responder cualquier pregunta técnica.',
            'inputSchema' => [
                'type' => 'object',
                'properties' => [
                    'consulta' => ['type' => 'string', 'description' => 'Palabras clave, ej. "git deshacer commit".'],
                    'categoria' => ['type' => 'string', 'description' => 'Opcional: nombre exacto de una categoría para filtrar.'],
                    'limite' => ['type' => 'integer', 'minimum' => 1, 'maximum' => 20, 'description' => 'Máximo de resultados (por defecto 8).'],
                ],
                'required' => ['consulta'],
                'additionalProperties' => false,
            ],
            'annotations' => $soloLectura,
        ],
        [
            'name' => 'leer_tip',
            'title' => 'Leer un tip',
            'description' => 'Devuelve el contenido completo (Markdown) de un tip por su id.',
            'inputSchema' => [
                'type' => 'object',
                'properties' => ['id' => ['type' => 'integer', 'minimum' => 1]],
                'required' => ['id'],
                'additionalProperties' => false,
            ],
            'annotations' => $soloLectura,
        ],
        [
            'name' => 'listar_categorias',
            'title' => 'Listar categorías',
            'description' => 'Lista las categorías de tips con cuántos tips tiene cada una, y cuántos no tienen categoría.',
            'inputSchema' => ['type' => 'object', 'properties' => new stdClass(), 'additionalProperties' => false],
            'annotations' => $soloLectura,
        ],
        [
            'name' => 'guardar_tip',
            'title' => 'Guardar un tip nuevo',
            'description' => 'Crea un tip nuevo. Úsalo solo si el usuario lo pidió o aprobó el texto. Formato sugerido para casos: ## Problema, ## Causa, ## Solución, ## Comandos. La categoría se crea si no existe. Rechaza contenido con contraseñas, llaves o tokens.',
            'inputSchema' => [
                'type' => 'object',
                'properties' => [
                    'nombre' => ['type' => 'string', 'description' => 'Título corto y buscable.'],
                    'contenido' => ['type' => 'string', 'description' => 'Contenido en Markdown.'],
                    'categoria' => ['type' => 'string', 'description' => 'Nombre de la categoría (preferir una existente).'],
                ],
                'required' => ['nombre', 'contenido', 'categoria'],
                'additionalProperties' => false,
            ],
            'annotations' => ['readOnlyHint' => false, 'destructiveHint' => false, 'idempotentHint' => false, 'openWorldHint' => false],
        ],
        [
            'name' => 'corregir_tip',
            'title' => 'Corregir un tip',
            'description' => 'Modifica un tip existente (título, contenido y/o categoría). La versión anterior se guarda en el historial. Úsalo solo si el usuario lo pidió o aprobó el cambio. Rechaza contenido con contraseñas, llaves o tokens.',
            'inputSchema' => [
                'type' => 'object',
                'properties' => [
                    'id' => ['type' => 'integer', 'minimum' => 1],
                    'nombre' => ['type' => 'string'],
                    'contenido' => ['type' => 'string', 'description' => 'Contenido completo nuevo en Markdown (reemplaza al anterior).'],
                    'categoria' => ['type' => 'string'],
                ],
                'required' => ['id'],
                'additionalProperties' => false,
            ],
            'annotations' => ['readOnlyHint' => false, 'destructiveHint' => true, 'idempotentHint' => true, 'openWorldHint' => false],
        ],
    ];
}

function llamarHerramienta(string $nombre, array $args): array
{
    $db = obtenerConexion();
    switch ($nombre) {
        case 'buscar_tips':
            return buscarTips($db, $args);
        case 'leer_tip':
            return leerTip($db, $args);
        case 'listar_categorias':
            return listarCategorias($db);
        case 'guardar_tip':
            return guardarTip($db, $args);
        case 'corregir_tip':
            return corregirTip($db, $args);
    }
    return resultado('Herramienta desconocida: ' . $nombre, true);
}

function resultado(string $texto, bool $error = false): array
{
    $r = ['content' => [['type' => 'text', 'text' => $texto]]];
    if ($error) {
        $r['isError'] = true;
    }
    return $r;
}

// ------------------------------------------------------------------ secretos

// Patrón => reemplazo. En "clave: valor" y "usuario:clave@" se conserva la etiqueta y se oculta el valor.
function patronesSecretos(): array
{
    return [
        '/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/' => '«oculto»',
        '/\bsk-[A-Za-z0-9_\-]{16,}/' => '«oculto»',
        '/\b(?:ghp|gho|ghs|ghu|github_pat)_[A-Za-z0-9_]{20,}/' => '«oculto»',
        '/\bAKIA[0-9A-Z]{16}\b/' => '«oculto»',
        '/\bAIza[0-9A-Za-z_\-]{30,}/' => '«oculto»',
        '/\bxox[abprs]-[A-Za-z0-9\-]{10,}/' => '«oculto»',
        '/\beyJ[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{5,}/' => '«oculto»',
        '/(:\/\/[^\s\/:@]+):(?!«)[^\s\/@]{3,}@/' => '$1:«oculto»@',
        '/\b(password|passwd|pwd|pass|contraseña|contrasena|clave|secret|secreto|token|api_key|apikey|api-key)(\s*[:=]\s*["\']?)(?!«)[^\s"\'`<>]{4,}/iu' => '$1$2«oculto»',
        '/\b(?=[A-Za-z0-9_\-]*[0-9])(?=[A-Za-z0-9_\-]*[A-Z])(?=[A-Za-z0-9_\-]*[a-z])[A-Za-z0-9_\-]{32,}\b/' => '«oculto»',
    ];
}

function contieneSecretos(string $texto): bool
{
    foreach (array_keys(patronesSecretos()) as $patron) {
        if (preg_match($patron, $texto)) {
            return true;
        }
    }
    return false;
}

function ocultarSecretos(string $texto): string
{
    foreach (patronesSecretos() as $patron => $reemplazo) {
        $texto = preg_replace($patron, $reemplazo, $texto) ?? $texto;
    }
    return $texto;
}

// ------------------------------------------------------------------ consultas

function normalizar(string $texto): string
{
    $t = mb_strtolower($texto, 'UTF-8');
    $t = strtr($t, ['á' => 'a', 'é' => 'e', 'í' => 'i', 'ó' => 'o', 'ú' => 'u', 'ü' => 'u', 'ñ' => 'n']);
    return $t;
}

function buscarTips(PDO $db, array $args): array
{
    $consulta = trim((string) ($args['consulta'] ?? ''));
    $limite = max(1, min(20, (int) ($args['limite'] ?? 8)));
    $categoria = trim((string) ($args['categoria'] ?? ''));
    $palabras = array_values(array_filter(
        preg_split('/[^\p{L}\p{N}_.\-]+/u', normalizar($consulta)) ?: [],
        static fn ($p) => mb_strlen($p) >= 2
    ));
    if (!$palabras) {
        return resultado('Escribe al menos una palabra de 2 letras para buscar.', true);
    }

    $sql = 'SELECT t.id, t.nombre, t.contenido, c.nombre AS categoria FROM tips t LEFT JOIN categorias c ON c.id = t.categoria_id';
    $parametros = [];
    if ($categoria !== '') {
        $sql .= ' WHERE c.nombre = :categoria';
        $parametros[':categoria'] = $categoria;
    }
    $stmt = $db->prepare($sql);
    $stmt->execute($parametros);

    $puntuados = [];
    foreach ($stmt->fetchAll() as $tip) {
        $titulo = normalizar($tip['nombre']);
        $cuerpo = normalizar($tip['contenido']);
        $puntos = 0;
        $coincide = 0;
        foreach ($palabras as $p) {
            $enTitulo = substr_count($titulo, $p);
            $enCuerpo = substr_count($cuerpo, $p);
            if ($enTitulo || $enCuerpo) {
                $coincide++;
            }
            $puntos += 5 * $enTitulo + min($enCuerpo, 5);
        }
        if ($coincide === 0) {
            continue;
        }
        $puntos += 10 * $coincide; // premia los tips que tienen todas las palabras
        $puntuados[] = [$puntos, $tip, $palabras];
    }
    usort($puntuados, static fn ($a, $b) => $b[0] <=> $a[0]);
    $puntuados = array_slice($puntuados, 0, $limite);

    if (!$puntuados) {
        return resultado('No hay tips que coincidan con "' . $consulta . '"' . ($categoria !== '' ? ' en la categoría ' . $categoria : '') . '.');
    }

    $lineas = [];
    foreach ($puntuados as [$puntos, $tip, $ps]) {
        $lineas[] = sprintf("- id %d · %s · [%s]\n  %s", $tip['id'], $tip['nombre'], $tip['categoria'] ?? 'sin categoría', fragmento($tip['contenido'], $ps));
    }
    return resultado(ocultarSecretos(count($puntuados) . " tips encontrados (usa leer_tip con el id para verlos completos):\n" . implode("\n", $lineas)));
}

function fragmento(string $contenido, array $palabras): string
{
    $plano = trim(preg_replace('/\s+/u', ' ', $contenido));
    $norm = normalizar($plano);
    $pos = 0;
    foreach ($palabras as $p) {
        $i = mb_strpos($norm, $p);
        if ($i !== false) {
            $pos = $i;
            break;
        }
    }
    $inicio = max(0, $pos - 60);
    return ($inicio > 0 ? '…' : '') . mb_substr($plano, $inicio, 200) . (mb_strlen($plano) > $inicio + 200 ? '…' : '');
}

function leerTip(PDO $db, array $args): array
{
    $id = (int) ($args['id'] ?? 0);
    $stmt = $db->prepare('SELECT t.id, t.nombre, t.contenido, c.nombre AS categoria, t.fecha_modificacion FROM tips t LEFT JOIN categorias c ON c.id = t.categoria_id WHERE t.id = :id');
    $stmt->execute([':id' => $id]);
    $tip = $stmt->fetch();
    if (!$tip) {
        return resultado('No existe un tip con id ' . $id . '.', true);
    }
    return resultado(ocultarSecretos(sprintf(
        "# %s\nid %d · categoría: %s · modificado: %s\n\n%s",
        $tip['nombre'], $tip['id'], $tip['categoria'] ?? 'sin categoría', $tip['fecha_modificacion'], $tip['contenido']
    )));
}

function listarCategorias(PDO $db): array
{
    $filas = $db->query('SELECT c.nombre, COUNT(t.id) AS n FROM categorias c LEFT JOIN tips t ON t.categoria_id = c.id GROUP BY c.id, c.nombre ORDER BY n DESC, c.nombre')->fetchAll();
    $sin = (int) $db->query('SELECT COUNT(*) FROM tips WHERE categoria_id IS NULL')->fetchColumn();
    $lineas = array_map(static fn ($f) => '- ' . $f['nombre'] . ': ' . $f['n'], $filas);
    $lineas[] = '- (sin categoría): ' . $sin;
    return resultado("Categorías:\n" . implode("\n", $lineas));
}

function idCategoria(PDO $db, string $nombre): int
{
    $stmt = $db->prepare('SELECT id FROM categorias WHERE nombre = :nombre');
    $stmt->execute([':nombre' => $nombre]);
    $id = $stmt->fetchColumn();
    if ($id) {
        return (int) $id;
    }
    $stmt = $db->prepare('INSERT INTO categorias (nombre) VALUES (:nombre)');
    $stmt->execute([':nombre' => $nombre]);
    return (int) $db->lastInsertId();
}

function validarTexto(array $args, bool $exigir): ?string
{
    foreach (['nombre' => 255, 'categoria' => 100, 'contenido' => MCP_MAX_CONTENIDO] as $campo => $max) {
        if (!array_key_exists($campo, $args)) {
            if ($exigir) {
                return 'Falta el campo "' . $campo . '".';
            }
            continue;
        }
        $valor = trim((string) $args[$campo]);
        if ($valor === '' || mb_strlen($valor) > $max) {
            return 'El campo "' . $campo . '" no puede estar vacío ni pasar de ' . $max . ' caracteres.';
        }
        if (contieneSecretos($valor)) {
            return 'No se guardó: el campo "' . $campo . '" parece tener una contraseña, llave o token. Quítalo (o reemplázalo por una referencia, ej. "en el gestor de contraseñas") y vuelve a intentar.';
        }
    }
    return null;
}

function guardarTip(PDO $db, array $args): array
{
    if ($error = validarTexto($args, true)) {
        return resultado($error, true);
    }
    $db->beginTransaction();
    $categoriaId = idCategoria($db, trim((string) $args['categoria']));
    $stmt = $db->prepare('INSERT INTO tips (nombre, contenido, categoria_id, fecha_creacion, fecha_modificacion) VALUES (:nombre, :contenido, :categoria, NOW(), NOW())');
    $stmt->execute([':nombre' => trim((string) $args['nombre']), ':contenido' => (string) $args['contenido'], ':categoria' => $categoriaId]);
    $id = (int) $db->lastInsertId();
    $db->commit();
    return resultado('Tip guardado con id ' . $id . ' en la categoría ' . trim((string) $args['categoria']) . '. Ya aparece en tips.smarteksoft.com.');
}

function corregirTip(PDO $db, array $args): array
{
    $id = (int) ($args['id'] ?? 0);
    unset($args['id']);
    if (!$args) {
        return resultado('Indica al menos un campo para cambiar: nombre, contenido o categoria.', true);
    }
    if ($error = validarTexto($args, false)) {
        return resultado($error, true);
    }

    $db->exec('CREATE TABLE IF NOT EXISTS tips_historial (
        id INT NOT NULL AUTO_INCREMENT,
        tip_id INT NOT NULL,
        nombre VARCHAR(255) NOT NULL,
        contenido MEDIUMTEXT NOT NULL,
        categoria_id INT NULL,
        origen VARCHAR(20) NOT NULL,
        fecha DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        KEY idx_historial_tip (tip_id, fecha)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci');

    $db->beginTransaction();
    $stmt = $db->prepare('SELECT id, nombre, contenido, categoria_id FROM tips WHERE id = :id FOR UPDATE');
    $stmt->execute([':id' => $id]);
    $actual = $stmt->fetch();
    if (!$actual) {
        $db->rollBack();
        return resultado('No existe un tip con id ' . $id . '.', true);
    }
    $stmt = $db->prepare('INSERT INTO tips_historial (tip_id, nombre, contenido, categoria_id, origen) VALUES (:id, :nombre, :contenido, :categoria, :origen)');
    $stmt->execute([':id' => $id, ':nombre' => $actual['nombre'], ':contenido' => $actual['contenido'], ':categoria' => $actual['categoria_id'], ':origen' => 'conector']);

    $nuevo = [
        ':nombre' => isset($args['nombre']) ? trim((string) $args['nombre']) : $actual['nombre'],
        ':contenido' => isset($args['contenido']) ? (string) $args['contenido'] : $actual['contenido'],
        ':categoria' => isset($args['categoria']) ? idCategoria($db, trim((string) $args['categoria'])) : $actual['categoria_id'],
        ':id' => $id,
    ];
    $stmt = $db->prepare('UPDATE tips SET nombre = :nombre, contenido = :contenido, categoria_id = :categoria, fecha_modificacion = NOW() WHERE id = :id');
    $stmt->execute($nuevo);
    $db->commit();
    return resultado('Tip ' . $id . ' actualizado (' . implode(', ', array_keys($args)) . '). La versión anterior quedó en el historial.');
}
