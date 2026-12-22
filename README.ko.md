# omp-paseo-harness

[![test](https://github.com/mud-the-developer/omp-paseo-harness/actions/workflows/test.yml/badge.svg)](https://github.com/mud-the-developer/omp-paseo-harness/actions/workflows/test.yml)
[![license: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**Claude Opus 5.6이 작업을 이끌고 구현하며, GPT-6.3 Astra는 첫 번째 예비 모델이다. 독립 검토는 Gemini Helium에 먼저 맡긴다.** 시작 모델을 직접 고를 수 있고, Codex를 끄거나 Gemini를 뺄 때도 두 설정을 따로 고칠 필요가 없다.

[Oh My Pi(OMP)](https://omp.sh)와 [Paseo](https://github.com/getpaseo/paseo)에서 함께 쓰는 설정이다. 모델 선택 규칙을 설치하며, 모델이나 계정 로그인은 포함하지 않는다. 실행기 패치는 Gemini 확장의 모델 한도를 고치는 선택 패치 하나뿐이다.

[English](README.md) · 세부 문서(`docs/`)는 영어로만 있다.

| 작업 | OMP 역할 | Paseo 프로필 | 첫 선택 |
| --- | --- | --- | --- |
| 총괄·계획 | `default`, `plan` | `plan` | Opus 5.6 medium |
| 어려운 추론 | `slow` | — | Opus 5.6 xhigh |
| 구현 | `task` | `build` | Opus 5.6 medium |
| 짧은 조회 | `smol` | `quick` | Haiku 5.5 low |
| 계획 검토 | `plan-review` 에이전트 | `plan-review` 또는 `review` | GPT·Gemini 계획은 Opus, Claude 계획은 Helium xhigh |
| 변경 검토 | `reviewer` 또는 `reviewer-claude` | `review` | GPT·Claude 작성분은 Helium xhigh, Gemini 작성분은 다른 계열로 고정 |
| 선택적 설계 자문 | `decision-check` 에이전트 | `second-opinion` | 조건에 맞을 때만 Carbon high 한 번 |

자동 위임에는 OMP 자체 에이전트를 쓴다. Paseo 에이전트는 요청할 때만 띄운다. [위임 스킬](omp/skills/omp-paseo-workbench/SKILL.md)은 총괄이 아니라 **실제로 작성한 모델**을 기준으로 검토자를 고른다.

## 들어 있는 것

| 구성 | 하는 일 | 파일 |
| --- | --- | --- |
| 역할 | 같은 역할 목록에서 Paseo에 넣을 모델과 추론 수준을 정한다. | [`omp/config.yml`](omp/config.yml), [`omp/agents/`](omp/agents/) |
| 대체 모델 | 일반 세션은 요청이 실패하거나 남은 사용량이 3%에 이르면 다른 구독으로 넘어갈 수 있다. | [모델 선택 규칙](docs/routing.md) |
| 검토 | OMP 검토는 적합한 모델 하나로 고정한다. Paseo 검토 실행기는 도구를 제한하고 자동 모델 전환을 끈다. | [`review-routing.ts`](omp/extensions/review-routing.ts), [`paseo-review.mjs`](omp/paseo-review.mjs) |
| 모델 하네스 | OMP 확장이 모델 계열에 맞는 짧은 규칙을 시스템 프롬프트 끝에 붙인다. | [`omp/model-harness.json`](omp/model-harness.json) |
| 지침 | 승인 경계, OMP 자체 위임을 기본으로 정한 짧은 블록, 단계별 작업·리뷰·요청받은 Paseo 에이전트 사용법을 적은 스킬. | [`omp/instructions/`](omp/instructions/), [`omp/skills/`](omp/skills/) |
| Paseo 프로필 | 일반 작업·총괄·읽기 전용 검토로 나눠 쓰는 프로필 여섯 개. | [`paseo/config.json`](paseo/config.json) |
| Gemini 경로 | Helium 검토, Neon·Hydrogen 대체 모델, 확장 설정, 확장의 Gemini 모델에 512K 컨텍스트를 주는 패치. | [Gemini 경로](docs/gemini-acp.md) |

Paseo 사용량 목록에 Codex 로그인을 하나씩, Antigravity 쿼터를 한 줄로 보이는 선택 사항인 사용량 플러그인은 별도 저장소 [paseo-omp-usage](https://github.com/mud-the-developer/paseo-omp-usage)로 옮겼다.

## 기능 선택

모든 기능은 뺄 수 있다. 다른 기능이 필요로 하는 기능을 빼면 설치기가 거부하고, 고른 기능은 다음 실행에도 유지한다.

| 기능 | 필요한 기능 | 설치하면 달라지는 것 |
| --- | --- | --- |
| `roles` | — | OMP의 역할, 대체 모델 목록, 호출별 모델 목록이 [`omp/config.yml`](omp/config.yml)을 따른다. Opus 5.6 medium이 기본 모델이 되고 Advisor는 꺼진다. |
| `review` | `roles` | OMP 검토를 작성자 계열에 따라 적합한 모델 하나로 고정한다. 읽기 전용 검토자 네 개, 검토용 설정, Paseo 검토 실행기를 설치한다. |
| `harness-rules` | — | 모델 계열마다 짧은 규칙을 시스템 프롬프트에 붙인다. |
| `gemini` | `roles` | 검토를 Helium xhigh에 먼저 맡기고, Neon과 Hydrogen을 대체 모델에 넣고, Carbon을 설계 자문에 쓴다. `~/.omp/plugins/package.json`에 확장과 하네스 패치를 등록하고, OMP를 닫은 상태에서 `bun install`은 직접 실행한다. 빼면 Gemini로 가는 경로가 없고 `~/.omp/plugins`도 건드리지 않는다. |
| `workbench` | `review` | 단계별 작업, 검토, Paseo 에이전트에 쓰는 `omp-paseo-workbench` 스킬. |
| `instructions` | `workbench` | `~/.omp/agent/AGENTS.md`의 승인·위임 블록. |
| `paseo-profiles` | `roles`, `review`, `harness-rules` | Paseo의 `omp`, `omp-lead`, `omp-review` 공급자, 프로필 여섯 개(Gemini 없이 네 개), 두 모델 메뉴. |
| `paseo-skills` | — | Paseo 스킬 선택을 Paseo 스킬 네 개로 맞춘다. |
| `ai-memory-off` | — | 등록된 ai-memory MCP 서버를 끈다. |
| `extended-context` | — | `extendedContext: true`. 토큰 단위 과금이면 비용이 늘 수 있다. |

```sh
bun scripts/install.mjs --without gemini                          # Gemini 경로만 빼고 전부
bun scripts/install.mjs --features roles,review,harness-rules     # 모델 선택, 검토, 모델 규칙만
bun scripts/install.mjs --without paseo-skills,ai-memory-off --apply
```

## 설치하면 달라지는 것

`--apply` 전에 읽는다. 파일만 생기는 것이 아니라 에이전트의 동작이 바뀐다.

- **Opus 5.6 medium이 기본 모델이 된다.** 모델을 직접 지정하면 그 선택이 우선이다. 설치기는 로그인 상태를 조회하지 않는다.
- **대부분의 작업이 Claude 사용량을 쓴다.** Astra는 Claude 요청이 실패하거나 남은 사용량이 예비분에 이르렀을 때, 또는 직접 골랐을 때 쓴다. ChatGPT 구독을 더 쓰려면 `slow`, `task`, `smol`, `prewalk`에서 Astra를 맨 앞에 둔다([방법](docs/routing.md#adapting-to-your-subscriptions)).
- **자동 자문 기능인 Advisor는 꺼진다.** Carbon은 검토자나 잔여 사용량이 없는 모델을 대신하지 않는다. Helium, Neon과 같은 Gemini 사용량을 쓴다.
- **검토는 Gemini Helium xhigh가 맡는다.** Google은 Helium을 실행 모델로, Neon이나 Carbon을 검토 모델로 권한다. 이 하네스는 Neon high보다 Antigravity 사용량을 덜 쓰도록 Helium xhigh를 고른다. Neon으로 검토하려면 `omp/config.yml`의 `review`, `review_claude`와 설치기의 Paseo 검사를 함께 바꾼다. `gemini` 기능을 빼면 Claude 작성분은 Astra가, GPT 작성분은 Opus가 검토한다. OMP 19.8부터 서브에이전트는 띄운 에이전트의 추론 단계를 넘지 못하므로, Workbench는 기본 검토를 띄우기 직전에 `medium` 리드를 검토 단계로 올리고 끝나면 되돌린다([모델 배정](docs/routing.md)).
- **에이전트에 승인 정책이 생긴다.** 지침 블록은 요청 범위 안의 커밋, 로컬 설치, 설정 수정을 묻지 않고 진행하게 하고, 위임도 묻지 않고 하게 한다. 파괴적인 작업, 자격 증명의 노출·복사·커밋, 구독 밖에서 생기는 API·연산 비용, push나 배포 같은 외부 게시는 사용자의 승인을 받게 한다. [`omp/instructions/AGENTS.md`](omp/instructions/AGENTS.md)를 읽고, 자기 규칙과 다르면 먼저 고친다.
- **단계별 작업은 편집 전 계획과 최종 변경을 독립적으로 검토한다.** 설계가 열려 있거나 여러 하위 시스템에 걸치거나 위험이 큰 작업이 해당한다. 단순 복제에 관한 스킬의 좁은 예외만 계획 검토를 생략할 수 있다. 나머지 작업은 직접 검증하고 요청할 때만 검토한다.
- **Paseo 스킬 선택을 네 개로 맞춘다.** 설치기가 `agents.skills.selection`을 `paseo`, `paseo-advisor`, `paseo-committee`, `paseo-handoff`로 바꾼다. 이미 있는 선택은 대체되므로, 자기 선택을 지키려면 먼저 `paseo/config.json`에서 `skills` 키를 지운다. 선택만 적고 스킬 파일은 복사하지 않는다. 설치는 Paseo 앱 설정의 **Paseo skills** 항목에서 한다. 선택에서 뺀 스킬은 거기서 확인해야 지워지고, 데몬이 관리하는 스킬 안의 파일은 데몬이 배포본과 같게 맞춘다(*소스로 확인*). 여기서 설치하는 `omp-paseo-workbench` 스킬이 이 스킬들과 위임 규칙을 어떻게 함께 쓸지 정한다. [Paseo 자체 스킬](docs/paseo.md#paseos-own-skills)에 적었다.
- **Paseo 도구를 역할별로 제한한다.** `omp`는 일반 작업, `omp-lead`는 에이전트 조정에 쓴다. `omp-review`에는 Paseo 도구를 주지 않는다. 직접 끈 도구는 계속 꺼 둔다. OMP의 도구 제한을 우회하지 않도록 Gemini 자체 도구도 끈다. [도구 설명](docs/paseo.md#paseo-tools-switched-off-for-omp-agents)을 참고한다.
- **OMP에 등록된 ai-memory 서버를 끈다.** `~/.omp/agent/mcp.json`에 `ai-memory` 항목이 있으면 설치기가 그 `enabled`를 `false`로 바꾼다. 항목이 없으면 아무것도 하지 않는다. [ai-memory](https://github.com/akitaonrails/ai-memory)의 스킬은 CLI를 부르고, 한 번 잰 결과 MCP 등록은 요청마다 11,251자를 더했다. 설치기는 항목만 보고, 그 스킬이나 CLI가 설치되어 있는지는 확인하지 않는다. MCP 서버로만 ai-memory를 쓰고 있다면 설치하기 전에 `omp/mcp.json`에서 `enabled`를 `true`로 바꿔 켜 둔다. 이 저장소는 ai-memory를 설치하지 않는다. ai-memory의 설치기로 더한 방법과 바꾼 설정은 [docs/ai-memory.md](docs/ai-memory.md)에 있다.
- **확장 컨텍스트가 켜진다.** OMP는 `extendedContext`를 "Use larger context windows where supported; may incur premium pricing"이라고 설명한다. 토큰 단위로 과금되는 경로를 쓰면 설치하기 전에 `omp/config.yml`에서 `false`로 바꾼다. 한 번 설치한 뒤에는 줄을 지우는 것으로는 부족하다. 병합이 이미 있는 값을 그대로 두기 때문이다.

## 설치

대상은 Linux, [Bun](https://bun.sh) 1.4.4, OMP 19.8.8–19.8.9이며 Paseo 0.22.1과 `omp-antigravity-acp-provider` 0.4.5는 선택이다. 지원 범위는 [`package.json`](package.json)의 `harness.supported`에 있다. 설치기는 쓰기 전에 범위 밖 버전을 알리고, OMP나 설치된 Paseo가 범위 밖이면 `--apply`를 거부한다. 사용할 구독은 OMP에서 로그인한다. Helium, Neon, Carbon을 쓰려면 [Gemini 확장](docs/gemini-acp.md)이 필요하다. 검토 실행기는 설치에 쓴 Bun을 사용하고, 데몬의 `PATH`에서 `omp`를 찾을 수 있어야 한다.

**로그인 후 Astra를 사용할 수 있는지 확인한다.** `omp models refresh`로 목록을 갱신한 뒤 `omp models find gpt-6.3-astra`로 찾는다. Codex 모델이 보이지 않으면 아래 미리 보기와 적용 명령에 `--gpt off`를 붙인다. Claude에 로그인하지 않으면 OMP가 Opus 대신 사용 가능한 다른 모델을 선택할 수 있다.

```sh
git clone https://github.com/mud-the-developer/omp-paseo-harness
cd omp-paseo-harness

bun scripts/install.mjs            # 계획만 출력하고 아무것도 쓰지 않는다
bun scripts/install.mjs --apply    # 기존 파일을 백업한 뒤 쓴다
bun scripts/install.mjs --audit    # 파일을 바꾸지 않고 관리 설정의 차이를 검사한다
```

`gemini` 기능을 골랐으면 OMP를 닫고 설치기가 등록한 패치된 확장을 설치한다.

```sh
bun install --cwd "$HOME/.omp/plugins" --ignore-scripts --omit=peer
```

그다음 OMP를 다시 시작한다. OMP는 설정을 바꿀 때 `config.yml`을 직접 다시 쓰고 설치기는 OMP의 잠금을 잡지 않으므로, 세션이 `/model`이나 `/login` 중일 때는 `--apply`를 실행하지 않는다. Paseo를 쓰면 설정을 다시 불러온 뒤 한 번 더 검사한다. 검사는 실행 중인 데몬에 `omp`, `omp-lead`, `omp-review`를 쓸 수 있는지 묻는다.

```sh
paseo reload
bun scripts/install.mjs --audit
paseo plugin install https://github.com/mud-the-developer/paseo-omp-usage.git --ref b23bdb07071dcee78abc32961ee1bc11d4419e96  # 선택
```

`--home <폴더>`로 별도 폴더에서 시험할 수 있다. `--only omp`는 Paseo를 건드리지 않는다. `--only paseo`는 현재 OMP 설정과 검토 제한이 이미 설치돼 있어야 한다. 처음에는 함께 설치한다. Paseo 플러그인은 샌드박스 없이 실행되므로 설치하기 전에 코드를 읽는다.

### 업데이트

1. `git pull --ff-only`.
2. 사용량 플러그인을 이 폴더의 예전 `paseo/plugins/omp-usage`에서 설치했다면 그 폴더가 없어졌으므로 먼저 바꾼다. `paseo plugin remove omp-usage` 뒤 위의 설치 명령을 실행한다.
3. `bun scripts/install.mjs`: 버전 경고를 보고 OMP, Paseo, 확장을 지원 버전에 맞춘 뒤 계획을 읽는다. 마지막 `--apply`의 기능 선택을 다시 쓴다. 기능 선택 이전에 설치했다면 Gemini 경로를 포함한 모든 기능이 선택된다. 쓰지 않으면 `--without gemini`를 붙인다.
4. `bun scripts/install.mjs --apply`. 계획이 `~/.omp/plugins`를 바꿨다면 OMP를 닫고 위의 `bun install` 명령을 실행한다.
5. OMP를 다시 시작하고 `paseo reload`를 실행한다.
6. `bun scripts/install.mjs --audit`.

업데이트는 하네스가 관리하지 않는 키, 직접 만든 프로필, 꺼 둔 공급자와 도구, 표시 블록 밖의 글을 그대로 둔다. 이전 버전이 설치했고 지금은 배포하지 않는 값과 프로필은 그 값과 같을 때만 정리한다. Gemini 경로를 빼면 배포한 `review`, `second-opinion` 프로필을 지운다. 다른 기능은 나중에 빼도 이미 설치한 파일을 지우지 않는다.

### 설치기가 바꾸는 것

| 대상 | 방식 |
| --- | --- |
| `~/.omp/agent/config.yml` | 관리하는 키와 목록을 바꾸고 나머지를 보존한다. 다시 쓰면 주석은 사라진다. Codex 전환은 다른 공급자의 비활성 상태를 유지한다. |
| `~/.omp/agent/mcp.json` | `mcpServers` 아래에 이미 있는 `ai-memory` 항목에만 `enabled: false`를 넣고, 다른 키는 그대로 옮긴다. 파일이나 항목이 없거나 이미 꺼져 있으면 아무것도 쓰지 않는다. |
| `~/.omp/agent/extensions/`, `agents/`, `review.yml`, `paseo-review.mjs` | 배포하는 확장과 검토자 정의 네 개, 검토용 설정과 실행기만 교체한다. |
| `~/.omp/agent/antigravity-acp-provider/config.json` | `gemini`만: `runtimeSource: cli`, `permissions: follow`, `nativeTools: disabled`를 병합하고 다른 키는 둔다. |
| `~/.omp/plugins/package.json`, `~/.omp/plugins/patches/` | `gemini`만: 패치를 먼저 복사하고 `omp-antigravity-acp-provider` 0.4.5 의존성과 `patchedDependencies` 항목을 더한다. 다른 키와 의존성은 그대로 둔다. 0.4.4용 하네스 패치 등록은 뺀다. 이 확장에 다른 패치가 등록돼 있으면 거부한다. 설치기는 `bun install`을 실행하지 않는다. |
| `~/.omp/agent/omp-paseo-harness.json` | 고른 기능. 다음 실행이 다시 쓴다. |
| `~/.agents/model-harness.json`, `~/.agents/skills/omp-paseo-workbench/` | 교체한다. |
| `~/.omp/agent/AGENTS.md` | `<!-- BEGIN omp-paseo-harness -->`와 `<!-- END … -->` 사이의 블록을 더하고, 다음 실행부터는 그 블록만 바꾼다. 블록 밖은 한 바이트도 바꾸지 않는다. 두 표시 줄은 예약되어 있어서, 다른 곳에 표시가 나오는 파일은 거부한다. |
| `~/.paseo/config.json` | 파일이 없으면 건너뛴다. OMP에서 프로필과 메뉴를 정하고 `id`로 병합한다. 관리 항목은 통째로 교체하고 중복과 다른 기본값은 제거한다. 직접 설정한 도구 제한은 합친다. |

업그레이드할 때는 예전 `routine-review` 프로필, 검토자 덮어쓰기, 이전 기본 메뉴와 6.2 설정 중 배포 당시 값과 같은 것만 정리한다. 직접 바꾼 항목은 남긴다. `~/.omp/agent/APPEND_SYSTEM.md`의 이전 관리 블록은 제거하고 남은 내용이 없을 때만 파일을 삭제한다.

이미 있던 파일은 먼저 `~/.omp/config-backups/omp-paseo-harness-<시각>/`에 복사하고, 같은 폴더의 `manifest.json`에 계획한 변경과 되돌리는 방법을 적는다. 그룹이나 다른 사용자가 쓸 수 있는 대상은 계획에 표시한다. 설치기는 OMP, Paseo, 플러그인을 설치하지 않고 어디에도 로그인하지 않는다. 데몬 비밀번호 해시가 들어 있는 `~/.paseo/config.json`은 읽고 다시 쓴다. 값은 그대로 옮기고, 파일과 백업은 원래 파일의 권한 비트를 유지한다. 다른 서버의 토큰이 들어 있을 수 있는 `~/.omp/agent/mcp.json`은 읽고, ai-memory 항목이 바뀔 때 같은 방식으로 다시 쓴다. 다른 자격 증명 저장소는 읽지 않는다. 대상이 심볼릭 링크이거나, 하드 링크가 더 있거나, 올바른 UTF-8이 아니거나, 설치할 스킬 폴더나 그 아래 `references` 폴더가 심볼릭 링크이거나 폴더가 아니면 아무것도 쓰지 않고 멈춘다. `mcp.json`에는 항목을 바꿔야 할 때만 이 검사를 적용한다. 별도의 설치 제거 기능은 없다. 되돌리려면 있던 파일은 백업에서 복원하고, 설치기가 새로 만든 파일은 지운다.

## 구독 전환

```sh
bun scripts/install.mjs --gpt off           # 미리 보기
bun scripts/install.mjs --gpt off --apply   # 관리 대상 Codex 경로와 메뉴 제외
bun scripts/install.mjs --gpt on --apply    # 다시 구독하면 복원
```

Codex를 끄면 두 메뉴, 역할 목록, 대체 순서에서 Astra가 함께 빠지며, 다음 설치에도 선택이 유지된다. 로그인 정보는 바꾸지 않는다. `--gpt`와 `--only`는 함께 쓰지 않는다. 적용 후 OMP를 다시 시작하고 Paseo 설정을 다시 불러온다.

Gemini를 쓰지 않으면 `--without gemini`로 설치한다. Claude 작성분은 Astra가, GPT 작성분은 Opus가 검토하고, Paseo의 `review`, `second-opinion` 프로필은 넣지 않는다. Helium, Neon, Carbon으로 고정한 검토·자문은 다른 모델로 자동 전환하지 않는다. [구독별 설명](docs/routing.md#adapting-to-your-subscriptions)을 참고한다.

## 모델마다 붙는 규칙

공통 승인은 [전역 지침](omp/instructions/AGENTS.md)에 두고, [모델 규칙](omp/model-harness.json)은 계열별 지침만 붙인다. 같은 대화 분기에서 스킬이 바뀌지 않았으면 앞서 읽은 본문을 가리킨다. 내용이 바뀌었거나 대화가 요약됐거나 원문을 요청하면 다시 전문을 준다. [동작 설명](docs/model-harness.md)을 참고한다.

## 확인한 것과 확인하지 않은 것

`bun test`로 임시 홈 설치·업그레이드, 역할 선택, 검토 제한, 지침 처리를 검사한다. 확장 타입 검사는 `bun install --ignore-scripts` 뒤 `bun run typecheck`로 한다. 이 테스트는 구독을 쓰거나 실제 계정을 확인하지 않는다.

아래는 **이전 설정의 기록**이다. 현재 모델 선택 규칙의 결과가 아니다. Linux 워크스테이션 한 대에서 OMP 19.2.1, Paseo 0.18.2, Bun 1.4.4로 확인했다.

- Gemini 쿼터가 바닥난 상태에서 `routine-review` 프로필로 만든 에이전트는 Sol로, `review` 프로필로 만든 에이전트는 Opus 5.5로 일했다.
- 429를 돌려주는 가짜 공급자로 실패하는 모델 셋을 차례로 지나 넷째 모델이 답했다.
- 이전 자동 자문 기능은 일부만 수정한 에이전트에 `blocker`를 보냈다. 지금은 기본으로 켜지지 않는다.
- README에 한 문장을 더하는 일은 리드가 직접 했다. 자료가 깨지는 버그를 맡기자 리드는 프로필을 읽고 `plan` 에이전트를 만든 뒤 턴을 끝냈고, 계획을 받아 구현한 다음 리뷰 에이전트를 만들고 둘을 보관했다. 당시 리드는 Astra였고 Paseo 프로필 에이전트를 썼다. Fable 리드가 네이티브 subagent로 단계 작업을 한 결과는 다음 항목에 있다.
- Paseo 스킬을 설치한 상태에서 Fable 리드가 advisor, committee, handoff를 당시 지침대로 실행했다. 실행마다 무엇을 했는지는 [docs/paseo.md](docs/paseo.md#paseos-own-skills)에 있다. 그 뒤 위임 절차를 `omp-paseo-workbench` 스킬로 옮겼다. 스킬로는 일상 리뷰를 한 번 실행했고 적힌 대로 됐으며, 위 세 가지는 다시 실행하지 않았다.
- 위임을 네이티브 subagent로 옮긴 뒤 Fable 리드로 아래를 확인했다. `task` subagent에 맡긴 버그 수정은 Sol이 했고 `reviewer-claude`가 Opus 5.5로 리뷰했다. 리드는 실제로 돈 모델과 작업자가 브리프의 제한을 지켰는지 확인했다. "리뷰만" 요청은 수정이나 커밋 없이 끝났다. Paseo 에이전트를 띄우라고 하자 리드는 `quick` 프로필과 `WORKBENCH_WORKER` 브리프로 만들고 결과를 확인한 뒤 에이전트를 보관했다. 워크스페이스 밖 폴더라 백그라운드 워크스페이스를 만들었고 그대로 남겼다. 단계 작업(작은 저장소의 저장을 중단에도 안전하게)에서 리드는 처음 다섯 번 직접 구현했다. 한 번은 리뷰 없이, 네 번은 지침 문구를 두 차례 바꾸는 동안 `reviewer`(Astra)의 리뷰만 받았다. 첫 편집 전에 단계 작업인지 밝히게 하자 두 번 모두 계획을 쓰고 Sol에 구현을 맡겼으며, Sol의 코드는 `reviewer-claude`(Opus 5.5)가, 리드가 직접 고친 부분은 `reviewer`(Astra)가 리뷰했다. 이는 경로가 맞았다는 뜻이지 코드가 합격했다는 뜻은 아니다. 한 번은 마지막 리뷰가 결함 없음으로 끝났고, 다른 한 번은 첫 저장 중 강제 종료 뒤 0바이트 저장소를 포함해 여전히 "incorrect"였다. 계획과 리뷰에 범위를 적게 하자 두 번 더 돌린 실행은 리뷰 두 번 만에 "범위 안 결함 없음" 판정을 받았다. 그러나 앞선 재현을 다시 돌리자 한 실행은 무작위 임시 이름을 고정하면 여전히 0바이트 저장소를 남겼고, 둘 다 심볼릭 링크 저장소를 일반 파일로 바꿨다. 스킬이 사용자의 기준을 그대로 두게 한 뒤 두 번 더 돌리자 보고는 판정과 확인된 수정을 나눴고 한 실행은 두 번째 수정 뒤 멈춰 사용자에게 물었다. 대신 심볼릭 링크를 따라 쓰는 기존 동작을 지키면서 둘 다 처음 실행의 `/proc/self/fd` 재현 두 건이 돌아왔다. 두 실행 모두 리드는 범위 안 지적을 구현한 Sol에 돌려보냈고 재리뷰는 Opus 5.5에 남았다. 그 뒤 지침은 별도 구현자를 요구하지 않고 그 선택을 OMP 기본 위임 안내에 맡겼다. 그 뒤 두 번 돌리자 리드는 단계 작업이라고 밝히고 직접 구현해 `reviewer`(Astra)의 리뷰를 받았다. 한 실행은 두 번째 수정 뒤 멈췄고, 다른 실행은 리뷰 한 번 뒤 일부를 고치고 재리뷰 없이 끝냈으며, 둘 다 완료라 하지 않고 남은 지적을 사용자에게 보고했다. 최종 문구에서 `task` subagent가 코드를 쓰라고 요청하자, 리드는 Sol에 구현을 맡기고 리뷰 지적을 매번 그 구현자에게 돌려보냈으며 `reviewer-claude`(Opus 5.5)가 두 번 다시 리뷰했다. 두 번째 수정 뒤 지적 하나를 남긴 채 멈췄다. 경로 범위를 요청에 적자(심볼릭 링크를 따라 쓰기는 유지, `/proc`처럼 꾸민 경로는 제외, 저장소 자신으로 풀리는 백업은 거부) 리뷰어는 꾸민 경로를 더는 지적으로 세지 않았다. 리드는 직접 구현했고 두 번째 수정 뒤 지적 둘을 남긴 채 멈췄다. 그 결과에 따로 돌린 확인은 통과했다. 직렬화, `fsync`, 이름 바꾸기에서 죽여도 옛 저장소가 온전했고, 심볼릭 링크 저장소는 따라 썼으며, 자신을 가리키는 백업은 거부됐다. 작은 동작 변경은 직접 고치고 `reviewer`의 리뷰를 받았다.

OMP 19.4.3, Paseo 0.19.1로 다시 확인한 것: 설치기를 임시 홈에 적용하고 그 설정으로 0.19.1 데몬을 띄우자 `omp` 공급자가 사용 가능으로 잡혔고 Fable 5.2의 기본 thinking은 `medium`이었다. 사용량 플러그인도 그 데몬에서 불러와졌다. 커뮤니티 플러그인과 Gemini 경로를 다시 확인한 결과는 [docs/paseo.md](docs/paseo.md#community-plugins-next-to-this-setup)와 [docs/gemini-acp.md](docs/gemini-acp.md)에 있다.

이 버전은 OMP 19.8.8, Paseo 0.22.1, Bun 1.4.4로 로그인 없는 임시 홈에서 확인했다. 각 기능을 필요한 기능과 함께 따로, 전체를, `--without gemini`를 적용하고 검사해 모두 통과했다. Gemini 경로는 `bun install` 뒤에 검사했다. 이전 공개 버전으로 설치한 홈을 업데이트하고 검사하는 일은 자동 테스트로 했으며 직접 넣은 키는 남았다. `bun install`로 설치한 확장은 실행기의 고정값과 해시가 같았다. OMP 19.8.6에서 패치한 0.4.4를 확인했을 때 Helium 한도는 512,000 토큰이었고, 실행기는 Helium xhigh 검토를 받아들이고 패치 없는 0.4.4는 거부했다. 이 버전으로 하지 않은 것: 그 실행기 확인, 그 설정으로 Paseo 데몬을 띄우는 것(따라서 공급자 검사)과 Helium의 실제 응답.

확인하지 않았다.

- 하네스 규칙 대부분의 행동 변화 효과. Astra가 방법이나 범위를 바꾸기 전에 알리라는 한 줄만 [소규모로 비교했다](docs/model-harness.md#why-these-rules). 자동 테스트는 맞는 블록이 주입되는지 확인한다.
- Claude나 Codex 쿼터가 실제로 바닥난 상태. 바닥난 것은 Gemini뿐이었다.
- Gemini 4 Hydrogen의 응답. Gemini 쿼터가 바닥난 뒤에 넣었다.
- 쓰고 있는 HOME에 설치기를 적용하는 것. 테스트는 임시 폴더에 적용한다. 원래 워크스테이션에서는 이전 버전의 설치기로 dry run만 했다. 설정 값, 규칙, 확장, Paseo 설정은 이미 들어 있다고 나왔고, 지침 블록 두 개는 더해질 것으로 나왔다.
- Windows와 macOS.

모델 이름이 바뀌면 [역할](omp/config.yml), [메뉴와 고정 모델](paseo/config.json), [계열별 규칙](omp/model-harness.json)을 맞추고 `bun test`를 실행한다.

## 에이전트용 안내

[AGENTS.md](AGENTS.md)는 코딩 에이전트가 이 저장소를 사용자에게 설치하고, 가진 구독에 맞게 고치고, 선택 항목을 설정하는 방법을 적은 문서다.

## 출처와 라이선스

MIT이며 [LICENSE](LICENSE)에 있다. [ACP 패치](omp/plugins/patches/omp-antigravity-acp-provider@0.4.5.patch)는 MIT인 [`omp-antigravity-acp-provider`](https://github.com/SenCha930511/omp-antigravity-acp-provider)의 파일 두 개를 고친다. 그 라이선스는 [`third-party/`](third-party/LICENSE.antigravity-acp-provider.txt)에 있다.

이 저장소는 OMP, Paseo, Anthropic, OpenAI, Google과 관계가 없다.
