<div align="center">

# berry-agent

**El agente personal autoevolutivo y sin supervisión para la era de la AGI — monta guardia por ti, corre largo y te conoce mejor en cada sesión.**

La conversación y el código son el núcleo. Cada capacidad — shell, habilidades,
navegador, planificador, memoria, interfaz web — se carga como un **plugin**.
Los plugins oficiales y comunitarios se montan por el mismo mecanismo; no
existe ninguna vía privada de primer partido.

<p>
  <a href="https://www.npmjs.com/package/berry-agent"><img alt="npm version" src="https://img.shields.io/npm/v/berry-agent?style=flat-square&color=cb3837"></a>
  <a href="https://github.com/miuiadmin/berry-agent/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/miuiadmin/berry-agent/ci.yml?branch=dev&style=flat-square"></a>
  <a href="./LICENSE"><img alt="Licencia: MIT" src="https://img.shields.io/badge/license-MIT-brightgreen?style=flat-square"></a>
  <a href="https://www.npmjs.com/package/berry-agent"><img alt="npm downloads" src="https://img.shields.io/npm/dm/berry-agent?style=flat-square&color=555555"></a>
  <a href="https://nodejs.org"><img alt="Node.js ≥ 24" src="https://img.shields.io/badge/node-%E2%89%A5%2024-339933?style=flat-square&logo=nodedotjs&logoColor=white"></a>
  <a href="https://www.typescriptlang.org"><img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white"></a>
</p>

<p>
  <a href="README.md">English</a> |
  <a href="README.zh.md">简体中文</a> |
  <a href="README.ko.md">한국어</a> |
  <a href="README.fr.md">Français</a> |
  <strong>Español</strong> |
  <a href="README.ru.md">Русский</a>
</p>

**17** funciones integradas incluidas en el paquete · **0** telemetría — sin
estadísticas ni informes de fallos

> Estado: `0.1.1-alpha.23` — alpha temprana, evolución rápida; la API de
> plugins aún puede cambiar antes de la 1.0.

</div>

---

## Dónde nos situamos

La AGI — la inteligencia artificial general — se acerca. Y detrás espera el RSI, la
mejora propia recursiva: el bucle de retroalimentación en el que las mejoras de un
sistema lo hacen aún mejor para mejorar. berry-agent no es ninguna de las dos cosas,
ni pretende serlo. Es una respuesta de ingeniería a la pregunta que esta época
plantea de verdad:

**Cuando la inteligencia sea barata y general, ¿quién monta guardia por ti?**

Un modelo de frontera pertenece a todos a la vez, así que no responde ante nadie —
ninguna petición cambia sus pesos. El valor de un agente corre en dirección contraria:
la inteligencia misma se abarata mes a mes, mientras que la parte que te conoce — tu
memoria, tus preferencias, las habilidades crecidas contigo — no puede regenerarse.
Esa asimetría es el producto.

Por eso entregamos la autoevolución como principio de producto, no como manifiesto.
Empieza con bucles acotados y verificables hoy mismo — las sesiones se sedimentan en
memoria, la experiencia se sedimenta en habilidades, cada ejecución queda reproducible
y auditable — y no con narrativas grandiosas de reescribirnos a nosotros mismos. El
sustrato posee las interfaces, los plugins aportan las capacidades, y la evolución
solo toca datos: la superficie de seguridad (puertas de capacidades, barandillas de
presupuesto, la línea de tiempo de auditoría) pertenece al anfitrión y queda fuera
del alcance de la evolución, para siempre.

## Por qué berry-agent

|                                          |                                                                                                                                                                                                                  |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Autónomo por diseño**                  | Ejecuciones guiadas por objetivos que no se detienen — probadas en soak durante horas y con recuperación verificada tras un `kill -9`. Menos intervención humana, autonomía total como meta.                     |
| **Te conoce mejor en cada sesión**       | Un bucle de autoevolución acotado — las sesiones se sedimentan en memoria, preferencias y habilidades; el comportamiento mejora con el uso. Auditable y borrable: la evolución solo toca datos, jamás la superficie de seguridad. |
| **Todo es un plugin**                    | Shell, habilidades, fetch web, cron, objetivos, subagentes, checkpoints, memoria, MCP, LSP, navegador, interfaz web… las 17 capacidades oficiales se montan por el mismo mecanismo que tus propias extensiones. |
| **Puertas de capacidad, no intuiciones** | Las capacidades peligrosas viven detrás de puertas explícitas — `berry doors list` muestra el estado de cada una. Instalar un plugin nunca implica concederle permisos.                                          |
| **Agnóstico del modelo**                 | Anthropic, OpenAI, Google y más detrás de una sola interfaz. Cambia de modelo con una variable de entorno, sin tocar código, sin encerrarse.                                                                     |
| **Sesiones de fiar**                     | Cada sesión vive en SQLite — fork, resume, search, reindex. Una aserción en tiempo de ejecución garantiza que lo que el modelo vio es exactamente lo que quedó registrado.                                       |
| **Tres superficies de automatización**   | La terminal para conducir, la interfaz web + HTTP `/v1/*` para supervisar, SDK y MCP para programas — un solo agente para todo tipo de consumidores.                                                             |
| **Cero telemetría** | Sin estadísticas de uso, sin informes de fallos, cero bytes enviados. Red por defecto: llamadas al modelo + tus acciones explícitas + una comprobación de versión de solo lectura al inicio interactivo del TUI (acotada, desactivable por variable de entorno) — nada más. |

## Autoevolución: acotada y auditable

Lo que «autoevolutivo» significa hoy, en concreto, en berry-agent:

- **Memoria que capitaliza** — `core:memory` persiste lo que importa entre sesiones: hechos, preferencias, estilo de trabajo. Cada conversación afina la siguiente.
- **La experiencia se vuelve habilidad** — los patrones recurrentes se sedimentan en paquetes de habilidades (`SKILL.md`): lo que crece es un oficio reutilizable, no solo un contexto más largo.
- **Cada paso queda auditable** — las sesiones aterrizan en SQLite bajo la aserción en tiempo de ejecución de que lo que el modelo vio es exactamente lo que se registró; rebobinar y reproducir son operaciones de primer nivel.
- **La evolución se detiene en los datos** — el agente jamás reescribe su propio sustrato ni sus puertas de seguridad. `~/.berry-agent/` es tuyo: inspecciónalo, respáldalo, bórralo.

## Inicio rápido

Requiere Node.js ≥ 24.

```bash
# Pruébalo sin instalar
npx berry-agent

# O instala globalmente
npm install -g berry-agent

# O el script de instalación en dos etapas (descarga primero, ejecuta después — nunca pipear curl a sh)
curl -fsSL -o install.sh https://raw.githubusercontent.com/miuiadmin/berry-agent/main/scripts/install.sh
sh install.sh
```

La instalación se completó cuando npm muestra `added N packages` — verifica
con `berry --version` (muestra la versión instalada). Las líneas amarillas
`npm warn` por el camino son avisos del ecosistema, no errores: la política de
aprobación de scripts de instalación de npm, y paquetes obsoletos hace tiempo
en lo profundo de la cadena de dependencias del proveedor de modelos
(p. ej. `node-domexception`). berry-agent en sí no incluye ningún script de
instalación (el enlace SQLite viene precompilado — no se compila nada), así
que el modo más estricto `npm install -g --ignore-scripts berry-agent` se
comporta igual y silencia los avisos de scripts.

Una vez instalado, el comando es **`berry`**:

```bash
berry                    # TUI: entra directamente en conversación (retoma la última sesión del directorio actual)
berry run "tarea única"  # ejecución única → stdout
berry sessions list      # sesiones: list / resume / fork / rename / search / reindex / export / import / delete (eliminar pide confirmación en dos pasos y es irreversible)
berry plugins list       # plugins: list / check / install / uninstall / mount / unmount / toggle / update
berry credentials list   # credenciales: add / list / rm (la TUI también tiene flujo OAuth)
berry doors list         # estado de las puertas de capacidad (solo lectura; abrir/cerrar vía TUI /doors open|close)
berry serve --port 7860  # host residente: interfaz web + superficie programática /v1/*
```

¿Actualizas desde alpha.1? El binario pasó a llamarse `berry` — corte limpio
sin alias de doble nombre: al actualizar, npm reemplaza automáticamente el
antiguo enlace `berry-agent` por `berry` y el antiguo nombre de comando deja de
funcionar; pasa tus scripts a `berry`.

El primer arranque crea `~/.berry-agent/`. El modelo por defecto es
`anthropic/claude-sonnet-5` (proporciona `ANTHROPIC_API_KEY`, o ejecuta `/setup`
en la TUI — un asistente que configura proveedores integrados y gateways
personalizados compatibles con Anthropic/OpenAI y surte efecto al instante);
sobrescríbelo con `BERRY_AGENT_MODEL`. La referencia completa de comandos, banderas, variables de
entorno y atajos de TUI está en la [guía de uso](./docs/usage.md) (en chino).

## Los 17 plugins integrados

Todos se envían con el paquete y están activados por defecto; cada uno
puede desactivarse individualmente. `core:issue` solo se carga una vez
configurado, y `core:request-user-input` registra su herramienta solo tras
activarlo (consulta la guía de uso).

| Plugin             | Aporta                                                      |
| ------------------ | ----------------------------------------------------------- |
| `core:exec`        | ejecución de shell                                          |
| `core:skills`      | paquetes de habilidades (`SKILL.md`)                        |
| `core:web`         | fetch web                                                   |
| `core:scheduler`   | tareas programadas estilo cron                              |
| `core:goal`        | ejecuciones continuas guiadas por objetivos                 |
| `core:subagent`    | subagentes aislados                                         |
| `core:checkpoint`  | instantáneas de frontera y rebobinado                       |
| `core:memory`      | memoria persistente                                         |
| `core:mcp`         | cliente MCP — monta servidores MCP externos                 |
| `core:lsp`         | cliente LSP — inteligencia de servidores de lenguaje        |
| `core:browser`     | automatización del navegador                                |
| `core:webui`       | panel web                                                   |
| `core:sdk`         | el acceso programático para programas                   |
| `core:obs`         | observabilidad                                              |
| `core:issue`       | modo de trabajo guiado por issues                           |
| `core:credentials` | bóveda de credenciales — inyección env y flujo OAuth device |
| `core:request-user-input` | preguntas estructuradas al usuario (opcional) |

Escribe el tuyo: un plugin es un manifiesto más un archivo de entrada — consulta la
[guía de desarrollo de plugins](./docs/plugin-development.md) (en chino) y los
[ejemplos](./examples) incluidos en el repositorio.

Ecosistema de terceros, con honestidad: la keyword de npm `berry-agent-plugin`
es la clave de descubrimiento — aún no hay plugins de terceros: la admisión espera
deliberadamente el encendido del gobierno de API en el primer lanzamiento estable.
Cualquier repositorio con un catálogo de marketplace puede agregar distribución, y
el `examples/` de este repositorio incluye uno que puedes probar con
`berry marketplace add ./examples`.

## Acceso programático

- **HTTP** — `berry serve` arranca un host residente con la interfaz web y
  una API JSON `/v1/*` versionada y autenticada por bearer; `serve --daemon` lo
  ejecuta en segundo plano (`serve status` / `serve stop`).
- **SDK** — un cliente TypeScript tipado (spawn stdio o HTTP directo) vive en el
  repositorio; el paquete npm `berry-agent-sdk` ya está en npm en fase alfa
  (`npm install berry-agent-sdk` lo instala directamente) y evoluciona con el
  repositorio principal.
- **MCP** — `berry mcp` expone el agente como servidor MCP, para que
  cualquier cliente MCP pueda conducirlo.
- **ACP** — `berry acp` expone el agente como un agente ACP v1, que editores y
  agregadores spawnean y conectan directamente; consulta la
  [guía de integración con agregadores](./docs/aggregators.md) (en chino).

## Arquitectura

El mecanismo en el sustrato, la política en los plugins: el host es dueño de los
puntos de extensión, hooks, eventos y barreras de seguridad; las capacidades se
expresan como plugins. Los 29 módulos forman un DAG unidireccional — la dirección
de cada dependencia está [impuesta por máquina](./docs/architecture.md) (en chino).

```mermaid
graph TD
    CLI["berry CLI<br/>run · sessions · plugins · doors · credentials · serve"]
    TUI["Interfaz de terminal"]
    WEB["Interfaz web + HTTP /v1/*"]
    HOST["Host — centro de ensamblaje<br/>puertas de capacidad · cronología de auditoría · presupuestos"]
    LOOP["Bucle del agente — StreamFn agnóstico del modelo"]
    PLUGINS["Capa de plugins<br/>20 puntos de extensión · 17 plugins integrados"]
    STORE[("SQLite<br/>sesiones · memoria · auditoría")]
    CLI --> HOST
    TUI --> HOST
    WEB --> HOST
    HOST --> LOOP
    LOOP --> PLUGINS
    LOOP --> STORE
    PLUGINS --> STORE
```

## Documentación

Los seis volúmenes están escritos actualmente en chino:

| Volumen                                               | Cubre                                                              |
| ----------------------------------------------------- | ------------------------------------------------------------------ |
| [Arquitectura](./docs/architecture.md)                | capas, topología de módulos, ejecución, modelo de seguridad        |
| [Guía de uso](./docs/usage.md)                        | instalación, comandos, TUI, variables de entorno                   |
| [Desarrollo de plugins](./docs/plugin-development.md) | manifiesto, capacidades ctx, puntos de extensión, publicación |
| [Guía de desarrollo](./docs/development.md)           | barreras, ley de topología, disciplina de tests, contribución      |
| [Manual de operaciones](./docs/operations.md)         | directorio de datos, copia y restauración, resolución de problemas |
| [Integración con agregadores](./docs/aggregators.md)  | embeber berry: descubrimiento, ejecución headless, serve, MCP, ACP |

## Desarrollo

```bash
npm install
npm run typecheck       # barrera 1: tsc --noEmit
npm test                # barrera 2: vitest run en dos fases (proyectos paralelos primero, timing al final)
npm run lint:topology   # barrera 3: DAG de módulos + snapshot de API + vocabulario + cobertura de hooks + estructura de docs públicos
npm run format:check    # barrera 4: prettier
npm run build           # cadena de build (webui → tsc → snapshot de declaraciones API)
```

Las cuatro barreras pasan en verde en CI en cada push. Para participar, consulta la
[guía de desarrollo](./docs/development.md) y [CONTRIBUTING.md](./CONTRIBUTING.md);
reporta vulnerabilidades vía [SECURITY.md](./SECURITY.md).

## Licencia

[MIT](./LICENSE)
