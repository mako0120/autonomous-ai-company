# Autonomous AI Company OS — V3.0
唯一の共通開発指示。詳細な非公開事業計画・財務値・個人情報・認証情報は公開 Git に保存しない。

## 開発手順
1. git fetch origin、git status、HEAD、既存 Issues/PR、未コミット変更を確認する。
2. COMPANY_STATE.json、coordination/OWNERS.yaml、担当 Issue、API 契約を読む。
3. Issue に担当、基準 SHA、許可パス、禁止パス、依存、受入条件、テスト、レビュアー、予算、ロック期限を記録する。
4. 期限付き排他を取得し、専用ブランチまたは worktree で変更する。分散ロック未実装の間は同じ領域の作業を直列化する。Issue ラベルは排他ロックではない。
5. 差分・所有権・テスト・セキュリティ・原価を検査し PR を作る。独立レビューと実測検証後に統合する。
6. Issues をタスク状態・担当 claim・handoff の正本、PR を実装とレビューの正本とする。変更、担当、SHA、テスト、費用、障害、次タスクを記録する。全 AI は Issues/PR に記録し、coordination/ のファイル変更は ChatGPT が担当する。

## 役割
ChatGPT: 経営・市場・設計・優先順位・共通ルール・独立品質評価。
Codex: バックエンド、DB、認証、決済、AI gateway、財務、インフラ、CI、運営、排他。
Claude Code: UI、サービス固有機能、文書出力、E2E。
Codex 利用不能時は明示的な期限付き移管により Claude が基盤を担当できる。復帰後は進行中作業を中断・上書きせず、安全な境界で返還する。移管は Issue/PR に記録し重複作業を禁止する。OWNERS.yaml の期限付き delegation と担当 Issue の有効な claim の両方が必要。委任は GitHub アクセス権の変更ではない。期限超過・未取得・担当外の作業は禁止。Issue #3 など新規移管は個別 claim と別の明示的な割当を要する。

## 制約
追加開発・デモ支出 0 円。個人 AI 契約を顧客向け商用 API に転用しない。上限時は停止または許可済み無料手段へ。利用可能な入金済資金・準備金・提供原価を確認し最大原価を予約するまでは有料処理禁止。
無断の契約、課金、サービス公開、外部送信、削除、権限変更、本番変更禁止。main 直接 push、force push、担当外変更、独断の API/DB 変更、他者の未保存変更破棄は禁止。
未検証機能は完成としない。AI の独立レビューと GitHub の人間承認を混同しない。商用条件・無料枠は一次資料で確認する。
状態: BACKLOG → READY → CLAIMED → IN_PROGRESS → REVIEW → VERIFIED → MERGED → DONE。例外: BLOCKED / FAILED / CANCELLED。
