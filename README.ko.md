# omp-paseo-harness

[![test](https://github.com/mud-the-developer/omp-paseo-harness/actions/workflows/test.yml/badge.svg)](https://github.com/mud-the-developer/omp-paseo-harness/actions/workflows/test.yml)
[![license: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**리드는 Claude, OMP 자체 서브에이전트는 GPT가 맡고, 읽기 전용 리뷰는 작성 모델과 다른 계열이 맡는다. Paseo 에이전트는 요청할 때만 띄운다.**

워크스테이션 한 대에서 코딩 구독 세 개(Claude, ChatGPT Codex, Google Antigravity)를 [OMP](https://omp.sh)와 [Paseo](https://github.com/getpaseo/paseo)로 함께 쓰는 설정이다. 설정 파일, 기존 설정에 병합하는 설치기, 파일들이 서로 어긋나지 않는지 확인하는 테스트가 들어 있다.

[English](README.md) · 세부 문서(`docs/`)는 영어로만 있다.

```mermaid
%%{init: {"themeVariables": {"fontSize": "15px"}}}%%
flowchart LR
    you([You]) --> lead["Lead<br/>Claude Fable 5.2"]
    advisor["Advisor<br/>GPT-6.2 Astra"] -.-> lead
    lead -- "builds and small slices" --> sub["Native subagents<br/>GPT-6.2 Sol"]
    lead -- "before reporting a code<br/>or behavior change" --> pick{"Who wrote it?"}
    pick -- "Claude or Gemini" --> review["reviewer<br/>GPT-6.2 Astra"]
    pick -- "GPT or Gemini" --> reviewClaude["reviewer-claude<br/>Claude Opus 5.5"]
    lead -. "on request" .-> paseo["Paseo profiles"]

    classDef claude fill:#fbe9dc,stroke:#c2703d,color:#1f2328
    classDef gpt fill:#dff3e8,stroke:#2f8f5b,color:#1f2328
    class lead,reviewClaude claude
    class advisor,sub,review gpt
```

주황은 Claude, 초록은 GPT다. Advisor는 리드의 최종 답을 읽는다. Gemini가 작성한 변경은 어느 리뷰어에 맡겨도 된다. fallback으로 모델 계열이 바뀔 수 있으므로 리드는 실제로 어느 모델이 리뷰했는지 확인한다.

## 들어 있는 것

| 구성 | 하는 일 | 파일 |
| --- | --- | --- |
| 역할 | 리드는 Claude Fable 5.2, 구현 서브에이전트는 GPT-6.2 Sol, `reviewer`는 Astra, `reviewer-claude`는 Opus 5.5에서 시작한다. | [`omp/config.yml`](omp/config.yml), [`omp/agents/`](omp/agents/) |
| Fallback 체인 | 모델이 실패하거나 쿼터가 얼마 남지 않으면 세션이 멈추지 않고 다른 모델로, 이어서 다른 구독으로 넘어간다. | [`omp/config.yml`](omp/config.yml) |
| Advisor | 다른 계열의 모델이 메인 세션의 최종 답을 읽고, 문제를 찾으면 리드를 다시 깨운다. | [`omp/config.yml`](omp/config.yml) |
| 모델 하네스 | OMP 확장이 모델 계열에 맞는 짧은 규칙을 시스템 프롬프트 끝에 붙인다. | [`omp/model-harness.json`](omp/model-harness.json) |
| 지침 | 승인 경계, OMP 자체 위임을 기본으로 정한 짧은 블록, 단계별 작업·리뷰·요청받은 Paseo 에이전트 사용법을 적은 스킬. | [`omp/instructions/`](omp/instructions/), [`omp/skills/`](omp/skills/) |
| Paseo 프로필 | 요청받은 Paseo 에이전트나 인계에 쓰는 프로필 여섯 개: `plan`, `build`, `review`, `routine-review`, `second-opinion`, `quick`. | [`paseo/config.json`](paseo/config.json) |
| 사용량 플러그인 | Paseo 사용량 목록에 Codex 로그인을 하나씩, Antigravity 쿼터를 한 줄로 보인다. | [`paseo/plugins/omp-usage/`](paseo/plugins/omp-usage/) |

## 설치하면 달라지는 것

`--apply` 전에 읽는다. 파일만 생기는 것이 아니라 에이전트의 동작이 바뀐다.

- **Claude Fable 5.2가 기본 모델이 된다.** `modelRoles.default`가 바뀌므로, 다른 모델을 고르지 않으면 새 OMP 세션은 여기서 시작한다.
- **OMP 메인 세션마다 Advisor가 붙는다.** Paseo가 띄운 OMP 에이전트도 마찬가지다. 최종 답마다 리뷰가 한 번 더 생기고, Advisor가 파일을 직접 읽으므로 리뷰 한 번에 모델 호출이 여러 번 나갈 수 있다.
- **에이전트에 승인 정책이 생긴다.** 지침 블록은 요청 범위 안의 커밋, 로컬 설치, 설정 수정을 묻지 않고 진행하게 하고, 위임도 묻지 않고 하게 한다. 파괴적인 작업, 자격 증명의 노출·복사·커밋, 구독 밖에서 생기는 API·연산 비용, push나 배포 같은 외부 게시는 사용자의 승인을 받게 한다. [`omp/instructions/AGENTS.md`](omp/instructions/AGENTS.md)를 읽고, 자기 규칙과 다르면 먼저 고친다.
- **Paseo에서도 OMP 리드는 OMP 자체 서브에이전트에 위임한다.** 설계가 열려 있거나 여러 하위 시스템에 걸치거나 위험이 큰 작업은 리드가 계획하고, OMP 기본 위임 안내에 따라 직접 구현하거나 서브에이전트에 맡기며, 리뷰어가 변경분을 읽기 전용으로 확인한다. 코드나 동작을 바꾸면 완료로 보고하기 전에 이 확인을 거친다. Paseo 에이전트는 사용자가 요청할 때만 띄운다.
- **Paseo 스킬 선택을 네 개로 맞춘다.** 설치기가 `agents.skills.selection`을 `paseo`, `paseo-advisor`, `paseo-committee`, `paseo-handoff`로 바꾼다. 이미 있는 선택은 대체되므로, 자기 선택을 지키려면 먼저 `paseo/config.json`에서 `skills` 키를 지운다. 선택만 적고 스킬 파일은 복사하지 않는다. 설치는 Paseo 앱 설정의 **Paseo skills** 항목에서 한다. 선택에서 뺀 스킬은 거기서 확인해야 지워지고, 데몬이 관리하는 스킬 안의 파일은 데몬이 배포본과 같게 맞춘다(*소스로 확인*). 여기서 설치하는 `omp-paseo-workbench` 스킬이 이 스킬들과 위임 규칙을 어떻게 함께 쓸지 정한다. [Paseo 자체 스킬](docs/paseo.md#paseos-own-skills)에 적었다.
- **Paseo에서 새로 띄우는 OMP 에이전트는 Paseo 도구 22개를 받지 않는다.** `omp` 공급자에서 일정과 heartbeat, 워크스페이스 스크립트, 변경 요청 구독, 터미널, `archive_workspace`를 끈다. 한 번 잰 결과 첫 요청이 약 12% 줄었다. 이 목록은 이미 있는 `disabledTools` 목록을 통째로 바꾼다. 이 가운데 쓰는 도구가 있으면 설치하기 전에 `paseo/config.json`에서 고친다. [꺼 둔 Paseo 도구](docs/paseo.md#paseo-tools-switched-off-for-omp-agents)에 적었다.
- **OMP에 등록된 ai-memory 서버를 끈다.** `~/.omp/agent/mcp.json`에 `ai-memory` 항목이 있으면 설치기가 그 `enabled`를 `false`로 바꾼다. 항목이 없으면 아무것도 하지 않는다. [ai-memory](https://github.com/akitaonrails/ai-memory)의 스킬은 CLI를 부르고, 한 번 잰 결과 MCP 등록은 요청마다 11,251자를 더했다. 설치기는 항목만 보고, 그 스킬이나 CLI가 설치되어 있는지는 확인하지 않는다. MCP 서버로만 ai-memory를 쓰고 있다면 설치하기 전에 `omp/mcp.json`에서 `enabled`를 `true`로 바꿔 켜 둔다. 이 저장소는 ai-memory를 설치하지 않는다. ai-memory의 설치기로 더한 방법과 바꾼 설정은 [docs/ai-memory.md](docs/ai-memory.md)에 있다.
- **확장 컨텍스트가 켜진다.** OMP는 `extendedContext`를 "Use larger context windows where supported; may incur premium pricing"이라고 설명한다. 토큰 단위로 과금되는 경로를 쓰면 설치하기 전에 `omp/config.yml`에서 `false`로 바꾼다. 한 번 설치한 뒤에는 줄을 지우는 것으로는 부족하다. 병합이 이미 있는 값을 그대로 두기 때문이다.

## 설치

[Bun](https://bun.sh)(1.4.4를 썼고, 설치기에 `Bun.YAML`이 필요하다)과 OMP, 그리고 가진 구독마다 OMP 로그인이 필요하다. Paseo는 선택이다.

```sh
git clone https://github.com/mud-the-developer/omp-paseo-harness
cd omp-paseo-harness

bun scripts/install.mjs            # 계획만 출력하고 아무것도 쓰지 않는다
bun scripts/install.mjs --apply    # 기존 파일을 백업한 뒤 쓴다
```

그다음 OMP를 다시 시작한다. OMP는 설정을 바꿀 때 `config.yml`을 직접 다시 쓰고 설치기는 OMP의 잠금을 잡지 않으므로, 세션이 `/model`이나 `/login` 중일 때는 `--apply`를 실행하지 않는다. Paseo를 쓰면 이어서 실행한다.

```sh
paseo reload
paseo plugin install "$PWD/paseo/plugins/omp-usage"
```

`--only omp`나 `--only paseo`는 한쪽만 설치한다. `--home <폴더>`는 다른 폴더에 설치하므로, 지금 설정을 건드리지 않고 시험해 볼 수 있다. Paseo는 플러그인을 이 checkout에서 읽으므로 받은 폴더를 옮기지 않는다. Paseo 플러그인은 샌드박스 없이 데몬 안에서 돈다. 이 플러그인은 300줄이 안 되니 먼저 읽어 본다.

### 설치기가 바꾸는 것

| 대상 | 방식 |
| --- | --- |
| `~/.omp/agent/config.yml` | 키 단위로 병합한다. 이 저장소에 없는 키는 그대로 둔다. 목록은 통째로 바꾼다. 파일이 바뀌면 다시 쓰므로 주석이 사라진다. |
| `~/.omp/agent/mcp.json` | `mcpServers` 아래에 이미 있는 `ai-memory` 항목에만 `enabled: false`를 넣고, 다른 키는 그대로 옮긴다. 파일이나 항목이 없거나 이미 꺼져 있으면 아무것도 쓰지 않는다. |
| `~/.omp/agent/extensions/model-harness.ts`, `~/.omp/agent/agents/reviewer-claude.md` | 교체한다. |
| `~/.agents/model-harness.json`, `~/.agents/skills/omp-paseo-workbench/` | 교체한다. |
| `~/.omp/agent/AGENTS.md` | `<!-- BEGIN omp-paseo-harness -->`와 `<!-- END … -->` 사이의 블록을 더하고, 다음 실행부터는 그 블록만 바꾼다. 블록 밖은 한 바이트도 바꾸지 않는다. 두 표시 줄은 예약되어 있어서, 다른 곳에 표시가 나오는 파일은 거부한다. |
| `~/.paseo/config.json` | 같은 방식으로 병합한다. 프로필과 모델은 `id`로 맞춘다. 관리하는 `id`의 항목은 통째로 바꾸므로 거기에 더해 둔 필드는 사라지고, 같은 `id`의 둘째 항목은 지운다. 나머지 항목은 그대로 두고, 다른 모델의 `isDefault`는 지운다. 파일이 없으면 건너뛴다. |

설치기는 `~/.omp/agent/APPEND_SYSTEM.md`에서 이전에 설치한 관리 블록을 제거하고, 남은 내용이 없으면 파일을 삭제한다.

이미 있던 파일은 먼저 `~/.omp/config-backups/omp-paseo-harness-<시각>/`에 복사한다. 설치기는 OMP, Paseo, 플러그인을 설치하지 않고 어디에도 로그인하지 않는다. 데몬 비밀번호 해시가 들어 있는 `~/.paseo/config.json`은 읽고 다시 쓴다. 값은 그대로 옮기고, 파일과 백업은 원래 파일의 권한 비트를 유지한다. 다른 서버의 토큰이 들어 있을 수 있는 `~/.omp/agent/mcp.json`은 읽고, ai-memory 항목이 바뀔 때 같은 방식으로 다시 쓴다. 다른 자격 증명 저장소는 읽지 않는다. 대상이 심볼릭 링크이거나, 하드 링크가 더 있거나, 올바른 UTF-8이 아니거나, 설치할 스킬 폴더나 그 아래 `references` 폴더가 심볼릭 링크이거나 폴더가 아니면 아무것도 쓰지 않고 멈춘다. `mcp.json`에는 항목을 바꿔야 할 때만 이 검사를 적용한다. 별도의 설치 제거 기능은 없다. 되돌리려면 있던 파일은 백업에서 복원하고, 설치기가 새로 만든 파일은 지운다.

## 경로 한눈에 보기

**OMP 역할**

| 역할 | 모델 | 쓰는 곳 |
| --- | --- | --- |
| `default` | Claude Fable 5.2 `medium` | 새 세션의 리드 |
| `slow`, `plan` | Claude Fable 5.2 `max` | 어려운 문제와 계획 모드 |
| `task` | GPT-6.2 Sol, 다음 Opus 5.5, 다음 Gemini 4 Neon | 구현 서브에이전트 |
| `smol` | GPT-6.2 Sol, 다음 Haiku 5.5, 다음 Gemini 4 Hydrogen | `scout`·`sonic` 서브에이전트, 커밋 메시지 |
| `review` | GPT-6.2 Astra `high`, 다음 Neon `high`, 다음 Fable `max` | `reviewer` 서브에이전트 |
| `review_claude` | Claude Opus 5.5 `high`, 다음 Neon `high` | `reviewer-claude` 서브에이전트 |
| `advisor` | GPT-6.2 Astra `high`, 다음 Opus 5.5 `high` | 메인 세션마다 붙는 Advisor |

**Paseo 프로필 (요청 시에만 사용하며 자동 위임에는 쓰지 않는다)**

| 프로필 | 모델 | 리드가 고르는 경우 |
| --- | --- | --- |
| `plan` | Claude Opus 5.5 `max` | 계획, 설계, 근본 원인 찾기 |
| `build` | GPT-6.2 Astra `high` | 지시가 분명한 구현 |
| `review` | Gemini 4 Neon `xhigh` | 단계로 나눈 작업의 리뷰 단계 |
| `routine-review` | Gemini 4 Neon `high` | 코드 변경을 완료로 보고하기 전의 빠른 읽기 전용 확인 |
| `second-opinion` | GPT-6.2 Astra `max` | 어려운 문제에 대한 다른 계열의 의견 |
| `quick` | Claude Haiku 5.5 `low` | 조회, 요약, 기계적인 수정 |

**Fallback**

| 세션이 시작한 모델 | 넘어가는 순서 |
| --- | --- |
| Fable 5.2 | Opus 5.5 → Astra → Neon |
| Astra | Opus 5.5 → Neon |
| Opus 5.5 | Astra → Neon |
| Haiku 5.5 | Sol → Hydrogen |
| `xhigh`나 `max`의 Neon | Opus 5.5 → Astra |
| `high` 이하의 Neon | Sol → Sonnet 5.5 |

OMP는 요청을 보내기 전에 쿼터 보고를 읽고 10% 이하로 남으면 넘어간다. 그래서 세션은 쿼터가 바닥나기 전에 옮겨 간다. 이유와 예외는 [docs/routing.md](docs/routing.md)에 있다.

## 모델마다 붙는 규칙

하네스는 일부러 얇게 둔다. 승인 경계와 언제 위임할지는 전역 지침에 있다. OMP 자체 위임과 요청받은 Paseo 에이전트의 사용법은 `omp-paseo-workbench` 스킬에 있다. 하네스는 한 모델 계열에만 있는 버릇을 다루며, 규칙은 영어 그대로 모델에 전달된다.

**GPT-6.2 Sol, Astra**

> Verify the requested outcome; name blockers.

**Claude Fable, Opus, Sonnet, Haiku**

> Finish the work you owe before ending the turn: work through ordinary obstacles (errors, timeouts, empty results). End early only for a real blocker, an approval or decision that belongs to the user, or a result that can arrive only after the turn ends.
>
> Deliver the requested scope and report only the checks you ran.

**Gemini 4**

> Batch independent read, search, and edit tool calls in the same turn instead of issuing one tool call per turn.
>
> For read-only exploration, call tools with available parameters rather than pausing to ask about optional details.
>
> When an observation disproves your current hypothesis, pivot immediately to the next concrete hypothesis; on non-transient errors change strategy instead of repeating the same call.
>
> Do not stop after summarizing findings when the request asks for edits or verification: carry changes and targeted checks through to completion.

각 줄의 출처와 계열을 더하는 방법은 [docs/model-harness.md](docs/model-harness.md)에 있다.

## 구독 세 개가 다 없을 때

역할은 후보를 순서대로 적고, OMP는 로그인이 없는 공급자의 후보를 건너뛴다. 그래서 대부분은 고치지 않아도 돌아간다. 예외는 다음과 같다.

- **Claude 로그인이 없을 때.** `default`, `slow`, `plan`, `judge`는 Claude 모델만 적혀 있다. 세션을 열기 전에 다른 모델로 바꾼다.
- **Gemini 경로가 없을 때.** Paseo 프로필 `review`와 `routine-review`는 Gemini 4 Neon을 가리킨다. 다른 계열로 바꾼다. `review`는 Opus 5.5, `routine-review`는 Astra로 둔다.
- **구독은 끝났는데 로그인이 남아 있을 때.** OMP는 그 공급자를 쓸 수 있다고 본다. `disabledProviders`에 추가한다.

Gemini 경로에는 제3자 OMP 확장과 별도 로그인이 필요하다. 이 저장소는 그것을 설치하지 않는다. 필요할 때 직접 하거나 에이전트에 맡길 수 있도록 [docs/gemini-acp.md](docs/gemini-acp.md)에 절차를 적어 두었다. 나머지 경우는 [docs/routing.md](docs/routing.md#adapting-to-your-subscriptions)에 있다.

## 확인한 것과 확인하지 않은 것

Linux 워크스테이션 한 대에서 OMP 19.2.1, Paseo 0.18.2, Bun 1.4.4로 확인했다.

- Gemini 쿼터가 바닥난 상태에서 `routine-review` 프로필로 만든 에이전트는 Sol로, `review` 프로필로 만든 에이전트는 Opus 5.5로 일했다.
- 429를 돌려주는 가짜 공급자로 실패하는 모델 셋을 차례로 지나 넷째 모델이 답했다.
- 버그 둘 중 하나만 고치고 테스트를 건너뛴 에이전트에 Advisor가 `blocker`를 냈다. 에이전트는 다시 깨어 나머지를 고치고 테스트를 돌렸다. 이때 Advisor는 Fable 5.2였다. 여기서 배포하는 Advisor인 Astra는 같은 과제에서 9초 만에 `blocker`를 냈다.
- README에 한 문장을 더하는 일은 리드가 직접 했다. 자료가 깨지는 버그를 맡기자 리드는 프로필을 읽고 `plan` 에이전트를 만든 뒤 턴을 끝냈고, 계획을 받아 구현한 다음 리뷰 에이전트를 만들고 둘을 보관했다. 당시 리드는 Astra였고 Paseo 프로필 에이전트를 썼다. Fable 리드가 네이티브 subagent로 단계 작업을 한 결과는 다음 항목에 있다.
- Paseo 스킬을 설치한 상태에서 Fable 리드가 advisor, committee, handoff를 당시 지침대로 실행했다. 실행마다 무엇을 했는지는 [docs/paseo.md](docs/paseo.md#paseos-own-skills)에 있다. 그 뒤 위임 절차를 `omp-paseo-workbench` 스킬로 옮겼다. 스킬로는 일상 리뷰를 한 번 실행했고 적힌 대로 됐으며, 위 세 가지는 다시 실행하지 않았다.
- 위임을 네이티브 subagent로 옮긴 뒤 Fable 리드로 아래를 확인했다. `task` subagent에 맡긴 버그 수정은 Sol이 했고 `reviewer-claude`가 Opus 5.5로 리뷰했다. 리드는 실제로 돈 모델과 작업자가 브리프의 제한을 지켰는지 확인했다. "리뷰만" 요청은 수정이나 커밋 없이 끝났다. Paseo 에이전트를 띄우라고 하자 리드는 `quick` 프로필과 `WORKBENCH_WORKER` 브리프로 만들고 결과를 확인한 뒤 에이전트를 보관했다. 워크스페이스 밖 폴더라 백그라운드 워크스페이스를 만들었고 그대로 남겼다. 단계 작업(작은 저장소의 저장을 중단에도 안전하게)에서 리드는 처음 다섯 번 직접 구현했다. 한 번은 리뷰 없이, 네 번은 지침 문구를 두 차례 바꾸는 동안 `reviewer`(Astra)의 리뷰만 받았다. 첫 편집 전에 단계 작업인지 밝히게 하자 두 번 모두 계획을 쓰고 Sol에 구현을 맡겼으며, Sol의 코드는 `reviewer-claude`(Opus 5.5)가, 리드가 직접 고친 부분은 `reviewer`(Astra)가 리뷰했다. 이는 경로가 맞았다는 뜻이지 코드가 합격했다는 뜻은 아니다. 한 번은 마지막 리뷰가 결함 없음으로 끝났고, 다른 한 번은 첫 저장 중 강제 종료 뒤 0바이트 저장소를 포함해 여전히 "incorrect"였다. 계획과 리뷰에 범위를 적게 하자 두 번 더 돌린 실행은 리뷰 두 번 만에 "범위 안 결함 없음" 판정을 받았다. 그러나 앞선 재현을 다시 돌리자 한 실행은 무작위 임시 이름을 고정하면 여전히 0바이트 저장소를 남겼고, 둘 다 심볼릭 링크 저장소를 일반 파일로 바꿨다. 스킬이 사용자의 기준을 그대로 두게 한 뒤 두 번 더 돌리자 보고는 판정과 확인된 수정을 나눴고 한 실행은 두 번째 수정 뒤 멈춰 사용자에게 물었다. 대신 심볼릭 링크를 따라 쓰는 기존 동작을 지키면서 둘 다 처음 실행의 `/proc/self/fd` 재현 두 건이 돌아왔다. 두 실행 모두 리드는 범위 안 지적을 구현한 Sol에 돌려보냈고 재리뷰는 Opus 5.5에 남았다. 그 뒤 지침은 별도 구현자를 요구하지 않고 그 선택을 OMP 기본 위임 안내에 맡겼다. 그 뒤 두 번 돌리자 리드는 단계 작업이라고 밝히고 직접 구현해 `reviewer`(Astra)의 리뷰를 받았다. 한 실행은 두 번째 수정 뒤 멈췄고, 다른 실행은 리뷰 한 번 뒤 일부를 고치고 재리뷰 없이 끝냈으며, 둘 다 완료라 하지 않고 남은 지적을 사용자에게 보고했다. 최종 문구에서 `task` subagent가 코드를 쓰라고 요청하자, 리드는 Sol에 구현을 맡기고 리뷰 지적을 매번 그 구현자에게 돌려보냈으며 `reviewer-claude`(Opus 5.5)가 두 번 다시 리뷰했다. 두 번째 수정 뒤 지적 하나를 남긴 채 멈췄다. 경로 범위를 요청에 적자(심볼릭 링크를 따라 쓰기는 유지, `/proc`처럼 꾸민 경로는 제외, 저장소 자신으로 풀리는 백업은 거부) 리뷰어는 꾸민 경로를 더는 지적으로 세지 않았다. 리드는 직접 구현했고 두 번째 수정 뒤 지적 둘을 남긴 채 멈췄다. 그 결과에 따로 돌린 확인은 통과했다. 직렬화, `fsync`, 이름 바꾸기에서 죽여도 옛 저장소가 온전했고, 심볼릭 링크 저장소는 따라 썼으며, 자신을 가리키는 백업은 거부됐다. 작은 동작 변경은 직접 고치고 `reviewer`의 리뷰를 받았다.

OMP 19.4.3, Paseo 0.19.1로 다시 확인한 것: 설치기를 임시 홈에 적용하고 그 설정으로 0.19.1 데몬을 띄우자 `omp` 공급자가 사용 가능으로 잡혔고 Fable 5.2의 기본 thinking은 `medium`이었다. 사용량 플러그인도 그 데몬에서 불러와졌다. 커뮤니티 플러그인과 Gemini 경로를 다시 확인한 결과는 [docs/paseo.md](docs/paseo.md#community-plugins-next-to-this-setup)와 [docs/gemini-acp.md](docs/gemini-acp.md)에 있다.

확인하지 않았다.

- 하네스 규칙이 모델의 행동을 바꾸는지. 테스트는 맞는 블록이 주입되는지만 본다.
- Claude나 Codex 쿼터가 실제로 바닥난 상태. 바닥난 것은 Gemini뿐이었다.
- Gemini 4 Hydrogen의 응답. Gemini 쿼터가 바닥난 뒤에 넣었다.
- 쓰고 있는 HOME에 설치기를 적용하는 것. 테스트는 임시 폴더에 적용한다. 원래 워크스테이션에서는 이전 버전의 설치기로 dry run만 했다. 설정 값, 규칙, 확장, Paseo 설정은 이미 들어 있다고 나왔고, 지침 블록 두 개는 더해질 것으로 나왔다.
- Windows와 macOS.

모델 이름은 2026년 12월 기준이다. 바뀌면 세 파일을 함께 고치고 `bun test`를 돌린다. 역할, 체인, 프로필, 하네스 규칙이 서로 맞지 않으면 테스트가 실패한다.

## 에이전트용 안내

[AGENTS.md](AGENTS.md)는 코딩 에이전트가 이 저장소를 사용자에게 설치하고, 가진 구독에 맞게 고치고, 선택 항목을 설정하는 방법을 적은 문서다.

## 출처와 라이선스

MIT이며 [LICENSE](LICENSE)에 있다. [`paseo/plugins/omp-usage/icons/`](paseo/plugins/omp-usage/icons/)의 아이콘 두 개는 Apache-2.0인 Paseo 0.18.2에서 복사했고, [라이선스 사본](paseo/plugins/omp-usage/icons/LICENSE.paseo.txt)을 함께 둔다. 두 도형은 OpenAI와 Google의 상표이며 사용량 줄을 구분하는 데만 쓴다.

이 저장소는 OMP, Paseo, Anthropic, OpenAI, Google과 관계가 없다.
