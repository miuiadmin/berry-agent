<div align="center">

# berry-agent

**L'agent personnel auto-évolutif et sans surveillance pour l'ère de l'AGI — il monte la garde, tourne longtemps et vous connaît mieux à chaque session.**

La conversation et le code sont le cœur. Chaque capacité — shell, compétences,
navigateur, planificateur, mémoire, interface web — se charge comme un
**plugin**. Les plugins officiels et communautaires empruntent le même mécanisme
de montage ; il n'existe aucune voie privée de premier parti.

<p>
  <a href="https://www.npmjs.com/package/berry-agent"><img alt="npm version" src="https://img.shields.io/npm/v/berry-agent?style=flat-square&color=cb3837"></a>
  <a href="https://github.com/miuiadmin/berry-agent/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/miuiadmin/berry-agent/ci.yml?branch=dev&style=flat-square"></a>
  <a href="./LICENSE"><img alt="License : MIT" src="https://img.shields.io/badge/license-MIT-brightgreen?style=flat-square"></a>
  <a href="https://www.npmjs.com/package/berry-agent"><img alt="npm downloads" src="https://img.shields.io/npm/dm/berry-agent?style=flat-square&color=555555"></a>
  <a href="https://nodejs.org"><img alt="Node.js ≥ 24" src="https://img.shields.io/badge/node-%E2%89%A5%2024-339933?style=flat-square&logo=nodedotjs&logoColor=white"></a>
  <a href="https://www.typescriptlang.org"><img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white"></a>
</p>

<p>
  <a href="README.md">English</a> |
  <a href="README.zh.md">简体中文</a> |
  <a href="README.ko.md">한국어</a> |
  <strong>Français</strong> |
  <a href="README.es.md">Español</a> |
  <a href="README.ru.md">Русский</a>
</p>

**17** fonctionnalités intégrées livrées avec le paquet · **0** télémétrie —
aucune statistique ni rapport de plantage

> Statut : `0.1.1-alpha.23` — alpha précoce, évolution rapide ; l'API des
> plugins peut encore évoluer avant la 1.0.

</div>

---

## Là où nous nous situons

L'AGI — l'intelligence artificielle générale — se rapproche. Et derrière elle attend
le RSI, l'auto-amélioration récursive : la boucle de rétroaction où les améliorations
d'un système le rendent meilleur pour s'améliorer encore. berry-agent n'est ni l'un
ni l'autre, et ne prétend pas l'être. C'est une réponse d'ingénieur à la question que
cette époque pose réellement :

**Quand l'intelligence devient bon marché et générale, qui monte la garde pour vous ?**

Un modèle de pointe appartient à la fois à tout le monde, donc ne répond devant
personne — aucune requête ne change ses poids. La valeur d'un agent va dans l'autre
sens : l'intelligence brute devient chaque mois moins chère, tandis que la part qui
vous connaît — votre mémoire, vos préférences, les compétences grandies avec vous —
ne peut pas être régénérée. Cette asymétrie, c'est le produit.

Nous livrons donc l'auto-évolution comme un principe produit, pas comme un manifeste.
Elle commence par des boucles bornées, vérifiables dès aujourd'hui — les sessions se
déposent en mémoire, l'expérience se dépose en compétences, chaque exécution reste
rejouable et auditable — et non par des récits grandioses de réécriture de soi. Le
socle possède les interfaces, les plugins portent les capacités, et l'évolution ne
touche jamais que les données : la surface de sûreté (portes de capacités,
garde-fous budgétaires, chronologie d'audit) appartient à l'hôte et reste hors de
portée de l'évolution, définitivement.

## Pourquoi berry-agent

|                                              |                                                                                                                                                                                                                            |
| -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Autonome par conception**                  | Des exécutions pilotées par objectif qui ne s'arrêtent pas — testées en continu pendant des heures, récupération vérifiée après un `kill -9`. Moins d'intervention humaine, l'autonomie complète pour objectif.            |
| **Vous connaît mieux à chaque session**      | Une boucle d'auto-évolution bornée — les sessions se déposent en mémoire, préférences et compétences ; le comportement s'améliore à l'usage. Auditable et effaçable : l'évolution ne touche que les données, jamais la surface de sûreté. |
| **Tout est plugin**                          | Shell, compétences, récupération web, cron, objectifs, sous-agents, points de contrôle, mémoire, MCP, LSP, navigateur, interface web… les 17 capacités officielles passent par le même mécanisme que vos propres extensions. |
| **Des portes de capacité, rien d'implicite** | Les capacités dangereuses vivent derrière des portes explicites — `berry doors list` affiche l'état de chacune. Installer un plugin n'implique jamais l'octroi de permissions.                                             |
| **Agnostique du modèle**                     | Anthropic, OpenAI, Google et d'autres derrière une seule interface. Changez de modèle avec une variable d'environnement, sans toucher au code, sans enfermement.                                                           |
| **Des sessions fiables**                     | Chaque session vit dans SQLite — fork, resume, search, reindex. Une assertion à l'exécution garantit que ce que le modèle a vu est exactement ce qui a été enregistré.                                                     |
| **Trois surfaces d'automatisation**          | L'interface terminale pour piloter, l'interface web + HTTP `/v1/*` pour superviser, SDK & MCP pour les programmes — un seul agent, tous les consommateurs.                                                                 |
| **Zéro télémétrie** | Pas de statistiques d’usage, pas de rapports de plantage, zéro octet envoyé. Réseau par défaut : appels de modèle + vos actions explicites + une vérification de version en lecture seule au démarrage interactif du TUI (bridée, désactivable par variable d’environnement) — rien d’autre. |

## Auto-évolution : bornée et auditable

Ce que « auto-évolutif » signifie concrètement, aujourd'hui, dans berry-agent :

- **Une mémoire qui capitalise** — `core:memory` persiste ce qui compte d'une session à l'autre : faits, préférences, style de travail. Chaque conversation affine la suivante.
- **L'expérience devient compétence** — les schémas récurrents se déposent en packs de compétences (`SKILL.md`) : ce qui grandit est un savoir-faire réutilisable, pas seulement un contexte plus long.
- **Chaque pas reste auditable** — les sessions atterrissent dans SQLite sous l'assertion à l'exécution que ce que le modèle a vu est exactement ce qui a été enregistré ; rembobiner et rejouer sont des opérations de premier rang.
- **L'évolution s'arrête aux données** — l'agent ne réécrit jamais son propre socle ni ses portes de sûreté. `~/.berry-agent/` est à vous : inspectez-le, sauvegardez-le, effacez-le.

## Démarrage rapide

Nécessite Node.js ≥ 24.

```bash
# Essayer sans installer
npx berry-agent

# Ou installer globalement
npm install -g berry-agent

# Ou le script d'installation en deux étapes (télécharger d'abord, exécuter ensuite — ne pipez jamais curl dans sh)
curl -fsSL -o install.sh https://raw.githubusercontent.com/miuiadmin/berry-agent/main/scripts/install.sh
sh install.sh
```

L'installation réussit quand npm affiche `added N packages` — vérifiez avec
`berry --version` (affiche la version installée). Les lignes jaunes `npm warn`
en chemin sont des avis à l'échelle de l'écosystème, pas des erreurs : la
politique d'approbation des scripts d'installation de npm, et des paquets
dépréciés depuis longtemps au fond de la chaîne de dépendances du fournisseur
de modèles (ex. `node-domexception`). berry-agent lui-même n'embarque aucun
script d'installation (la liaison SQLite est précompilée — rien à compiler),
donc le mode plus strict `npm install -g --ignore-scripts berry-agent` se
comporte à l'identique et fait disparaître les avertissements de scripts.

Une fois installé, la commande est **`berry`** :

```bash
berry                    # TUI : plongez directement dans la conversation (reprend la dernière session du répertoire courant)
berry run "one-shot"     # exécution unique → stdout
berry sessions list      # sessions : list / resume / fork / rename / search / reindex / export / import / delete (la suppression se fait en deux étapes et est irréversible)
berry plugins list       # plugins : list / check / install / uninstall / mount / unmount / toggle / update
berry credentials list   # identifiants : add / list / rm (le TUI propose aussi un flux OAuth)
berry doors list         # état des portes de capacité (lecture seule ; ouverture/fermeture via TUI /doors open|close)
berry serve --port 7860  # hôte résident : interface web + surface programmatique /v1/*
```

Vous mettez à niveau depuis alpha.1 ? Le nom du binaire est désormais `berry` —
coupe nette sans alias à double nom : la mise à niveau npm remplace
automatiquement l'ancien lien `berry-agent` par `berry`, l'ancien nom de
commande cesse de fonctionner ; adaptez vos scripts pour utiliser `berry`.

Le premier lancement crée `~/.berry-agent/`. Le modèle par défaut est
`anthropic/claude-sonnet-5` (fournissez `ANTHROPIC_API_KEY`, ou lancez `/setup`
dans la TUI — un assistant qui configure les fournisseurs intégrés et des
passerelles personnalisées compatibles Anthropic/OpenAI, effet immédiat) ;
surchargez avec `BERRY_AGENT_MODEL`. La référence complète des commandes, drapeaux, variables
d'environnement et raccourcis TUI se trouve dans le [guide d'utilisation](./docs/usage.md) (en chinois).

## Les 17 plugins intégrés

Tous livrés avec le paquet et activés par défaut ; chacun peut être
désactivé individuellement. `core:issue` ne se charge qu'une fois configuré,
et `core:request-user-input` n'enregistre son outil qu'après activation
(voir le guide d'utilisation).

| Plugin             | Apporte                                                   |
| ------------------ | --------------------------------------------------------- |
| `core:exec`        | exécution shell                                           |
| `core:skills`      | packs de compétences (`SKILL.md`)                         |
| `core:web`         | récupération web                                          |
| `core:scheduler`   | tâches planifiées façon cron                              |
| `core:goal`        | exécutions continues pilotées par objectif                |
| `core:subagent`    | sous-agents isolés                                        |
| `core:checkpoint`  | instantanés de frontière & retour arrière                 |
| `core:memory`      | mémoire persistante                                       |
| `core:mcp`         | client MCP — monter des serveurs MCP externes             |
| `core:lsp`         | client LSP — intelligence des serveurs de langage         |
| `core:browser`     | automatisation du navigateur                              |
| `core:webui`       | tableau de bord web                                       |
| `core:sdk`         | l'accès programmatique pour les programmes             |
| `core:obs`         | observabilité                                             |
| `core:issue`       | mode de travail piloté par les tickets                    |
| `core:credentials` | coffre d'identifiants — injection env & flux OAuth device |
| `core:request-user-input` | questions structurées à l'utilisateur (optionnel) |

Écrire le vôtre : un plugin, c'est un manifeste plus un fichier d'entrée — voir le
[guide de développement de plugins](./docs/plugin-development.md) (en chinois) et les
[exemples](./examples) livrés dans le dépôt.

Écosystème tiers, en toute honnêteté : le mot-clé npm `berry-agent-plugin` est la
clé de découverte — aucun plugin tiers pour l'instant, l'accueil attend
volontairement l'allumage de la gouvernance d'API à la première version stable.
Tout dépôt doté d'un catalogue marketplace peut agréger la distribution, et le
`examples/` de ce dépôt en contient un à essayer via `berry marketplace add
./examples`.

## Accès programmatique

- **HTTP** — `berry serve` démarre un hôte résident avec l'interface web et
  une API JSON `/v1/*` versionnée et authentifiée par bearer ; `serve --daemon`
  le lance en arrière-plan (`serve status` / `serve stop`).
- **SDK** — un client TypeScript typé (spawn stdio ou HTTP direct) vit dans le
  dépôt ; le paquet npm `berry-agent-sdk` est sur npm en version alpha
  (`npm install berry-agent-sdk` l'installe directement) et suit l'évolution du
  dépôt principal.
- **MCP** — `berry mcp` expose l'agent comme serveur MCP, pilotable par
  n'importe quel client MCP.
- **ACP** — `berry acp` expose l'agent comme un agent ACP v1, spawné directement par
  les éditeurs et agrégateurs ; voir le
  [guide d'intégration aux agrégateurs](./docs/aggregators.md) (en chinois).

## Architecture

Le mécanisme dans le substrat, la politique dans les plugins : l'hôte possède
points d'extension, hooks, événements et barrières de sécurité ; les capacités
s'expriment en plugins. Les 29 modules forment un DAG unidirectionnel — la
direction de chaque dépendance est [appliquée par la
machine](./docs/architecture.md) (en chinois).

```mermaid
graph TD
    CLI["berry CLI<br/>run · sessions · plugins · doors · credentials · serve"]
    TUI["Interface terminale"]
    WEB["Interface web + HTTP /v1/*"]
    HOST["Hôte — cœur d'assemblage<br/>portes de capacité · chronique d'audit · budgets"]
    LOOP["Boucle d'agent — StreamFn indépendant du modèle"]
    PLUGINS["Couche de plugins<br/>20 points d'extension · 17 plugins intégrés"]
    STORE[("SQLite<br/>sessions · mémoire · audit")]
    CLI --> HOST
    TUI --> HOST
    WEB --> HOST
    HOST --> LOOP
    LOOP --> PLUGINS
    LOOP --> STORE
    PLUGINS --> STORE
```

## Documentation

Les six volumes sont actuellement rédigés en chinois :

| Volume                                                   | Couvre                                                        |
| -------------------------------------------------------- | ------------------------------------------------------------- |
| [Architecture](./docs/architecture.md)                   | couches, topologie des modules, exécution, modèle de sûreté   |
| [Guide d'utilisation](./docs/usage.md)                   | installation, commandes, TUI, variables d'environnement       |
| [Développement de plugins](./docs/plugin-development.md) | manifeste, capacités ctx, points d'extension, publication |
| [Guide de développement](./docs/development.md)          | barrières, loi de topologie, discipline de test, contribution |
| [Manuel d'exploitation](./docs/operations.md)            | répertoire de données, sauvegarde & restauration, dépannage   |
| [Intégration aux agrégateurs](./docs/aggregators.md)     | intégrer berry : découverte, exécution headless, serve, MCP, ACP |

## Développement

```bash
npm install
npm run typecheck       # barrière 1 : tsc --noEmit
npm test                # barrière 2 : vitest run en deux phases (projets parallèles d'abord, timing en dernier)
npm run lint:topology   # barrière 3 : DAG des modules + snapshot API + vocabulaire + couverture des hooks + structure des docs publics
npm run format:check    # barrière 4 : prettier
npm run build           # chaîne de build (webui → tsc → snapshot des déclarations API)
```

Les quatre barrières passent au vert en CI à chaque push. Pour contribuer, voir le
[guide de développement](./docs/development.md) et [CONTRIBUTING.md](./CONTRIBUTING.md) ;
signalez les vulnérabilités via [SECURITY.md](./SECURITY.md).

## Licence

[MIT](./LICENSE)
