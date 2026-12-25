import { describe, expect, it } from 'vitest';
import { classify, summarizePlan } from '#impl/3.2-terraform/plan-summary.ts';
import { change, planOf } from './plan-builder.ts';
import { loadFixture } from './plan.ts';

describe('1. plan summary', () => {
  it('classifies every documented action list, and anything else as unknown', () => {
    expect(classify(['no-op'])).toBe('no-op');
    expect(classify(['create'])).toBe('create');
    expect(classify(['read'])).toBe('read');
    expect(classify(['update'])).toBe('update');
    expect(classify(['delete'])).toBe('delete');
    expect(classify(['delete', 'create'])).toBe('replace');
    expect(classify(['create', 'delete'])).toBe('replace');
    expect(classify(['forget'])).toBe('forget');
    expect(classify(['create', 'forget'])).toBe('unknown');
    expect(classify(['delete', 'delete'])).toBe('unknown');
    expect(classify(['Create'])).toBe('unknown');
    expect(classify([])).toBe('unknown');
  });

  it('counts every change in a realistic plan', () => {
    expect(summarizePlan(loadFixture('production-change')).counts).toEqual({
      create: 8,
      update: 4,
      replace: 1,
      delete: 2,
      forget: 1,
      unknown: 0,
      read: 1,
      'no-op': 7,
    });
  });

  it('lists replacements, deletions and imports in plan order, including deposed objects', () => {
    const summary = summarizePlan(loadFixture('production-change'));
    expect(summary.replaced).toEqual(['aws_db_instance.main']);
    expect(summary.deleted).toEqual(['aws_instance.web (deposed 1d3f6e4a)', 'aws_s3_bucket.exports_legacy']);
    expect(summary.imported).toEqual(['aws_iam_role.web']);
    expect(summary.unrecognized).toEqual([]);
  });

  it('counts a replacement as one add and one destroy in the heading', () => {
    const replaceOnly = planOf([
      change('aws_db_instance.main', ['create', 'delete'], { identifier: 'saas' }),
    ]);
    expect(summarizePlan(replaceOnly).markdown.split('\n')[0]).toBe(
      '### Terraform plan: 1 to add, 0 to change, 1 to destroy',
    );
    const importOnly = planOf([
      change('aws_iam_role.web', ['no-op'], { name: 'saas-web' }, { importId: 'saas-web' }),
    ]);
    expect(summarizePlan(importOnly).markdown.split('\n')[0]).toBe(
      '### Terraform plan: 1 to import, 0 to add, 0 to change, 0 to destroy',
    );
  });

  it('renders the pull request comment for a realistic plan', () => {
    expect(summarizePlan(loadFixture('production-change')).markdown).toBe(
      [
        '### Terraform plan: 1 to import, 9 to add, 4 to change, 3 to destroy, 1 to forget',
        '',
        '| Change | Count |',
        '| --- | --- |',
        '| create | 8 |',
        '| update | 4 |',
        '| replace | 1 |',
        '| delete | 2 |',
        '| forget | 1 |',
        '| read | 1 |',
        '| no-op | 7 |',
        '',
        '**Replaced:**',
        '- `aws_db_instance.main`',
        '',
        '**Deleted:**',
        '- `aws_instance.web (deposed 1d3f6e4a)`',
        '- `aws_s3_bucket.exports_legacy`',
        '',
        '**Imported:**',
        '- `aws_iam_role.web`',
        '',
      ].join('\n'),
    );
  });

  it('reports a plan with nothing to do as no changes', () => {
    const summary = summarizePlan(loadFixture('no-changes'));
    expect(summary.counts['no-op']).toBe(6);
    expect(summary.markdown).toBe(
      ['### Terraform plan: no changes', '', '| Change | Count |', '| --- | --- |', '| no-op | 6 |', ''].join(
        '\n',
      ),
    );
    expect(summarizePlan(planOf([])).markdown).toBe('### Terraform plan: no changes\n');
    const readOnly = planOf([
      change('data.aws_caller_identity.current', ['read'], { account_id: '111122223333' }),
    ]);
    expect(summarizePlan(readOnly).markdown.split('\n')[0]).toBe('### Terraform plan: no changes');
  });

  it('flags action lists it does not recognize instead of guessing', () => {
    const summary = summarizePlan(
      planOf([
        change('aws_s3_bucket.logos', ['create', 'forget'], { bucket: 'saas-logos' }),
        change('aws_vpc.main', ['no-op'], { cidr_block: '10.0.0.0/16' }),
      ]),
    );
    expect(summary.counts.unknown).toBe(1);
    expect(summary.unrecognized).toEqual(['aws_s3_bucket.logos']);
    const lines = summary.markdown.split('\n');
    expect(lines[0]).toBe('### Terraform plan: 0 to add, 0 to change, 0 to destroy');
    expect(lines).toContain('| unknown | 1 |');
    expect(lines.slice(-3)).toEqual([
      '**Unrecognized actions, review by hand:**',
      '- `aws_s3_bucket.logos`: ["create","forget"]',
      '',
    ]);
  });
});
