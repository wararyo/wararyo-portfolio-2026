// 公開先の設定とコンテンツの整合性の検証（実装計画1-3）。
// 問題は「エラー」と「警告」に分ける。CONTENT_LENIENT=1 のときは、コンテンツの不足をエラーではなく警告にする。

import { CAPABILITY_IDS } from '../../data/capabilities.ts';
import type { AudienceConfig } from '../site-config.ts';

export type Issue = { level: 'error' | 'warning'; message: string };

type WorkForValidation = {
  id: string;
  data: { title: string; summary: string; eyecatchAlt: string; audience: string[]; draft: boolean };
};

/**
 * @param allWorks 下書きも含むすべての作品
 * @param audienceWorks その公開先に載せる作品（下書きを除いたもの）
 * @param knownAudiences audiences/ に定義された公開先のid
 */
export function validateAudience(
  audience: AudienceConfig,
  allWorks: readonly WorkForValidation[],
  audienceWorks: readonly WorkForValidation[],
  knownAudiences: readonly string[],
  lenient: boolean,
): Issue[] {
  const issues: Issue[] = [];
  const contentLevel: Issue['level'] = lenient ? 'warning' : 'error';
  const where = `audiences/${audience.id}.yaml`;
  const available = new Set(audienceWorks.map((w) => w.id));
  const exists = new Set(allWorks.map((w) => w.id));

  const checkSlug = (slug: string, field: string) => {
    if (available.has(slug)) return;
    const reason = exists.has(slug) ? 'この公開先に載せない作品（下書き、または audience に含まれない）' : '存在しない作品';
    issues.push({ level: contentLevel, message: `${where}: ${field} の「${slug}」は${reason}` });
  };

  audience.featured.forEach((slug) => checkSlug(slug, 'featured'));
  if (new Set(audience.featured).size !== audience.featured.length) {
    issues.push({ level: 'error', message: `${where}: featured に同じ作品が重複している` });
  }
  for (const [capability, slugs] of Object.entries(audience.usedIn)) {
    if (!CAPABILITY_IDS.includes(capability)) {
      issues.push({ level: 'error', message: `${where}: usedIn の「${capability}」は知らない項目（${CAPABILITY_IDS.join('、')}）` });
      continue;
    }
    slugs.forEach((slug) => checkSlug(slug, `usedIn.${capability}`));
  }

  // 作品の audience に、定義されていない公開先が書かれていないか（綴りの間違いを見つける）
  for (const work of allWorks) {
    for (const id of work.data.audience) {
      if (!knownAudiences.includes(id)) {
        issues.push({ level: 'error', message: `works/${work.id}: audience の「${id}」は audiences/ に定義されていない` });
      }
    }
  }

  // 載せる作品の、ひとことの説明と代替テキスト
  for (const work of audienceWorks) {
    if (!work.data.summary.trim()) issues.push({ level: contentLevel, message: `works/${work.id}: summary（ひとことの説明）が空` });
    if (!work.data.eyecatchAlt.trim()) issues.push({ level: contentLevel, message: `works/${work.id}: eyecatchAlt（代替テキスト）が空` });
  }
  return issues;
}

/** 問題を表示し、エラーがあれば例外を投げてビルドを止める */
export function reportIssues(issues: readonly Issue[], context: string): void {
  const warnings = issues.filter((i) => i.level === 'warning');
  const errors = issues.filter((i) => i.level === 'error');
  if (warnings.length) {
    console.warn(`[${context}] 警告 ${warnings.length}件:\n${warnings.map((w) => `  - ${w.message}`).join('\n')}`);
  }
  if (errors.length) {
    throw new Error(`[${context}] エラー ${errors.length}件:\n${errors.map((e) => `  - ${e.message}`).join('\n')}`);
  }
}
