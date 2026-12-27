import { describe, it, expect } from 'vitest';
import { Specialization } from '../../../src/shared/types/domain.types.js';
import {
  resolveFrameworkSelectOptions,
  resolveGroupedFrameworkOptions,
  resolveQuickStackChips,
  resolveSelectedFrameworkSlug,
} from '../../../web/src/utils/quickStackChips.js';

describe('TASK-70.2: Hybrid Smart Quick Stack Chips Mapping', () => {
  const trendingFromApi = [
    {
      id: 'NODEJS_TS',
      slug: 'node.js',
      labelEn: 'Node.js / TS',
      labelAr: 'Node.js / TS',
      count: 42,
    },
    { id: 'REACT', slug: 'react', labelEn: 'React', labelAr: 'رياكت (React)', count: 35 },
    {
      id: 'DJANGO_PYTHON',
      slug: 'python',
      labelEn: 'Django / Python',
      labelAr: 'ديجانغو (Django)',
      count: 29,
    },
    {
      id: 'DOCKER_K8S',
      slug: 'docker',
      labelEn: 'Docker & K8s',
      labelAr: 'دوكر & Kubernetes',
      count: 21,
    },
    {
      id: 'FLUTTER',
      slug: 'flutter',
      labelEn: 'Flutter / Dart',
      labelAr: 'فلاتر (Flutter)',
      count: 18,
    },
    {
      id: 'SQL_POSTGRES',
      slug: 'postgresql',
      labelEn: 'SQL / PostgreSQL',
      labelAr: 'SQL / PostgreSQL',
      count: 15,
    },
  ];

  it('defaults to top 6 trending stacks from stats (or static fallback when empty)', () => {
    const defaultChips = resolveQuickStackChips({
      trendingStacks: trendingFromApi,
      specialization: '',
      query: '',
    });
    expect(defaultChips).toHaveLength(6);
    expect(defaultChips[0].slug).toBe('node.js');

    const fallbackChips = resolveQuickStackChips({
      trendingStacks: [],
      specialization: '',
      query: '',
    });
    expect(fallbackChips.length).toBeGreaterThanOrEqual(6);
  });

  it('populates full specialization frameworks for dropdown and syncs aliases with selected option', () => {
    const backendOptions = resolveFrameworkSelectOptions(Specialization.BACKEND);
    expect(backendOptions.length).toBeGreaterThan(6);
    expect(backendOptions.some((o) => o.id === 'FASTAPI')).toBe(true);

    const allOptions = resolveFrameworkSelectOptions('');
    expect(allOptions.length).toBeGreaterThan(backendOptions.length);

    expect(resolveSelectedFrameworkSlug('nodejs', backendOptions)).toBe('node');
    expect(resolveSelectedFrameworkSlug('لارافيل', backendOptions)).toBe('laravel');
    expect(resolveSelectedFrameworkSlug('unknown-xyz', backendOptions)).toBe('');
  });

  it('swaps chips instantly when a specialization is selected', () => {
    const mobileChips = resolveQuickStackChips({
      trendingStacks: trendingFromApi,
      specialization: Specialization.MOBILE,
      query: '',
    });
    expect(mobileChips.some((c) => c.id === 'FLUTTER')).toBe(true);
    expect(mobileChips.some((c) => c.id === 'REACT_NATIVE')).toBe(true);
    expect(mobileChips.some((c) => c.id === 'LARAVEL')).toBe(false);
  });

  it('swaps chips instantly when typing bilingual track keywords (backend / باك اند / frontend / mobile)', () => {
    const backendEn = resolveQuickStackChips({
      trendingStacks: trendingFromApi,
      specialization: '',
      query: 'backend',
    });
    expect(backendEn.some((c) => c.id === 'LARAVEL')).toBe(true);
    expect(backendEn.some((c) => c.id === 'NODEJS_TS')).toBe(true);

    const backendAr = resolveQuickStackChips({
      trendingStacks: trendingFromApi,
      specialization: '',
      query: 'باك اند',
    });
    expect(backendAr.some((c) => c.id === 'LARAVEL')).toBe(true);

    const frontendEn = resolveQuickStackChips({
      trendingStacks: trendingFromApi,
      specialization: '',
      query: 'frontend',
    });
    expect(frontendEn.some((c) => c.id === 'NEXTJS')).toBe(true);
    expect(frontendEn.some((c) => c.id === 'LARAVEL')).toBe(false);
  });

  it('keeps chip and grouped framework labels in English only across languages', () => {
    const defaultChips = resolveQuickStackChips({
      trendingStacks: trendingFromApi,
      specialization: '',
      query: '',
    });
    for (const chip of defaultChips) {
      expect(chip.labelAr).toBe(chip.labelEn);
      expect(/[\u0600-\u06FF]/.test(chip.labelAr)).toBe(false);
    }

    const groups = resolveGroupedFrameworkOptions();
    expect(groups.length).toBe(10);
    for (const group of groups) {
      expect(group.options.length).toBeGreaterThan(0);
      for (const opt of group.options) {
        expect(opt.labelAr).toBe(opt.labelEn);
        expect(/[\u0600-\u06FF]/.test(opt.labelAr)).toBe(false);
      }
    }
  });
});
