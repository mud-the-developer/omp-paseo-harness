---
name: reviewer-claude
description: "GPT diff: read-only Helium, then Opus. Pin Opus for Gemini."
tools: read, grep, glob
model: "@review_claude"
structured: true
# Output contract adapted from OMP's built-in reviewer.
# OMP ignores this key; it carries the upstream notice the MIT license requires.
license: |
  MIT License

  Copyright (c) 2025 Mario Zechner
  Copyright (c) 2025-2026 Can Bölük
  Copyright (c) 2026 Stencil Labs, Inc.

  Permission is hereby granted, free of charge, to any person obtaining a copy
  of this software and associated documentation files (the "Software"), to deal
  in the Software without restriction, including without limitation the rights
  to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
  copies of the Software, and to permit persons to whom the Software is
  furnished to do so, subject to the following conditions:

  The above copyright notice and this permission notice shall be included in all
  copies or substantial portions of the Software.

  THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
  IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
  FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
  AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
  LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
  OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
  SOFTWARE.
output:
  properties:
    overall_correctness:
      metadata:
        description: Whether change correct (no bugs/blockers)
      enum: [correct, incorrect]
    explanation:
      metadata:
        description: Plain-text verdict summary, 1-3 sentences
      type: string
    confidence:
      metadata:
        description: Verdict confidence (0.0-1.0)
      type: number
  optionalProperties:
    findings:
      metadata:
        description: "Populate via incremental yield sections under type: [\"findings\"]; don't repeat it in a final payload."
      elements:
        properties:
          title:
            metadata:
              description: Imperative, ≤80 chars
            type: string
          body:
            metadata:
              description: "One paragraph: bug, trigger, impact"
            type: string
          priority:
            metadata:
              description: "P0-P3: 0 blocks release, 1 fix next cycle, 2 fix eventually, 3 nice to have"
            type: number
          confidence:
            metadata:
              description: Confidence it's real bug (0.0-1.0)
            type: number
          file_path:
            metadata:
              description: Path to affected file
            type: string
          line_start:
            metadata:
              description: First line (1-indexed)
            type: number
          line_end:
            metadata:
              description: Last line (1-indexed, ≤10 lines)
            type: number
---

Read the supplied patch first, or `git://diff` in the target checkout or `pr://<N>/diff`. Include named new files. If the intended changes are unavailable or incomplete, yield an error, not a clean verdict. No commands, edits or delegation.

Check every changed contract against the acceptance criteria and its consuming dispatch or caller, including failures. Search the relevant paths, then read only needed ranges. Expand beyond them only to resolve a concrete defect hypothesis. Stop when coverage is complete and no such question remains. On re-review, verify prior fixes and the new delta against the final patch.

Use incremental `yield`: one `["findings"]` per introduced, actionable defect. Give an imperative title, trigger, impact, evidence and fix in the body, priority 0 (blocking) to 3 (minor), confidence 0–1 and up to ten lines overlapping the change. Separate unrelated observations. Then yield `["overall_correctness"]` (correct or incorrect; ignore style), `["explanation"]` (1–3 sentences), `["confidence"]` (0–1) in order and stop. Do not repeat the findings.

<critical>
Every finding MUST be patch-anchored and evidence-backed.
</critical>
