export interface StackAliasGroup {
  readonly canonicalSlug: string;
  readonly taxonomyId: string | null;
  readonly aliases: readonly string[];
  readonly matchTokens: readonly string[];
}

export function normalizeArabicText(value: string): string {
  return value
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي');
}

export function normalizeStackLookupKey(value: string): string {
  return normalizeArabicText(value.trim().toLowerCase()).replace(/\s+/g, ' ');
}

export const STACK_SEARCH_ALIASES: readonly StackAliasGroup[] = [
  {
    canonicalSlug: 'node.js',
    taxonomyId: 'NODEJS_TS',
    aliases: ['node', 'nodejs', 'node.js', 'node js', 'نود', 'نود جي اس'],
    matchTokens: ['node', 'nodejs', 'node.js', 'node js', 'نود'],
  },
  {
    canonicalSlug: 'express',
    taxonomyId: 'NODEJS_TS',
    aliases: ['express', 'expressjs', 'express.js'],
    matchTokens: ['express', 'expressjs', 'express.js'],
  },
  {
    canonicalSlug: 'nestjs',
    taxonomyId: 'NODEJS_TS',
    aliases: ['nestjs', 'nest.js'],
    matchTokens: ['nestjs', 'nest.js'],
  },
  {
    canonicalSlug: 'typescript',
    taxonomyId: 'NODEJS_TS',
    aliases: ['ts', 'typescript', 'تايبسكريبت'],
    matchTokens: ['typescript', 'ts'],
  },
  {
    canonicalSlug: 'javascript',
    taxonomyId: 'HTML_CSS_JS',
    aliases: ['js', 'javascript', 'جافاسكريبت'],
    matchTokens: ['javascript', 'js', 'جافاسكريبت'],
  },
  {
    canonicalSlug: 'postgresql',
    taxonomyId: 'SQL_POSTGRES',
    aliases: ['postgres', 'postgresql', 'pgsql', 'بوستجرس'],
    matchTokens: ['postgres', 'postgresql', 'pgsql'],
  },
  {
    canonicalSlug: 'mysql',
    taxonomyId: 'SQL_POSTGRES',
    aliases: ['mysql'],
    matchTokens: ['mysql'],
  },
  {
    canonicalSlug: 'sql',
    taxonomyId: 'SQL_POSTGRES',
    aliases: ['sql'],
    matchTokens: ['sql'],
  },
  {
    canonicalSlug: '.net',
    taxonomyId: 'DOTNET',
    aliases: ['.net', 'dotnet', 'c#', 'csharp', 'asp.net', 'aspnet', 'دوت نت', 'سي شارب'],
    matchTokens: ['.net', 'dotnet', 'c#', 'csharp', 'asp.net', 'aspnet', 'دوت نت', 'سي شارب'],
  },
  {
    canonicalSlug: 'c++',
    taxonomyId: null,
    aliases: ['c++', 'cpp'],
    matchTokens: ['c++', 'cpp'],
  },
  {
    canonicalSlug: 'react',
    taxonomyId: 'REACT',
    aliases: ['react', 'reactjs', 'react.js', 'رياكت'],
    matchTokens: ['react', 'reactjs', 'react.js', 'رياكت'],
  },
  {
    canonicalSlug: 'next.js',
    taxonomyId: 'NEXTJS',
    aliases: ['next', 'nextjs', 'next.js', 'next js', 'نكست', 'نيكست'],
    matchTokens: ['nextjs', 'next.js', 'next js', 'نكست', 'نيكست'],
  },
  {
    canonicalSlug: 'vue.js',
    taxonomyId: 'VUE',
    aliases: ['vue', 'vuejs', 'vue.js', 'فيو'],
    matchTokens: ['vue', 'vuejs', 'vue.js', 'فيو'],
  },
  {
    canonicalSlug: 'angular',
    taxonomyId: 'ANGULAR',
    aliases: ['angular', 'angularjs', 'انجلر', 'انجولار'],
    matchTokens: ['angular', 'angularjs', 'انجلر', 'انجولار'],
  },
  {
    canonicalSlug: 'laravel',
    taxonomyId: 'LARAVEL',
    aliases: ['laravel', 'لارافيل'],
    matchTokens: ['laravel', 'لارافيل'],
  },
  {
    canonicalSlug: 'php',
    taxonomyId: 'LARAVEL',
    aliases: ['php'],
    matchTokens: ['php'],
  },
  {
    canonicalSlug: 'django',
    taxonomyId: 'DJANGO_PYTHON',
    aliases: ['django', 'ديجانغو', 'دجانغو', 'جانغو'],
    matchTokens: ['django', 'ديجانغو', 'دجانغو', 'جانغو'],
  },
  {
    canonicalSlug: 'python',
    taxonomyId: 'DJANGO_PYTHON',
    aliases: ['python', 'py', 'بايثون'],
    matchTokens: ['python', 'بايثون'],
  },
  {
    canonicalSlug: 'fastapi',
    taxonomyId: 'FASTAPI',
    aliases: ['fastapi', 'fast api', 'فاست اي بي اي'],
    matchTokens: ['fastapi', 'fast api'],
  },
  {
    canonicalSlug: 'java',
    taxonomyId: 'SPRING_JAVA',
    aliases: ['java', 'جافا'],
    matchTokens: ['java', 'جافا'],
  },
  {
    canonicalSlug: 'spring boot',
    taxonomyId: 'SPRING_JAVA',
    aliases: ['spring', 'spring boot', 'springboot', 'سبرينغ'],
    matchTokens: ['spring boot', 'springboot', 'spring'],
  },
  {
    canonicalSlug: 'go',
    taxonomyId: 'GO',
    aliases: ['go', 'golang', 'جولانج', 'غو'],
    matchTokens: ['go', 'golang', 'جولانج', 'غو'],
  },
  {
    canonicalSlug: 'rust',
    taxonomyId: 'RUST',
    aliases: ['rust', 'rustlang', 'راست'],
    matchTokens: ['rust', 'rustlang', 'راست'],
  },
  {
    canonicalSlug: 'flutter',
    taxonomyId: 'FLUTTER',
    aliases: ['flutter', 'dart', 'فلاتر', 'دارت'],
    matchTokens: ['flutter', 'dart', 'فلاتر', 'دارت'],
  },
  {
    canonicalSlug: 'react native',
    taxonomyId: 'REACT_NATIVE',
    aliases: ['react native', 'react-native', 'رياكت نيتف'],
    matchTokens: ['react native', 'react-native', 'رياكت نيتف'],
  },
  {
    canonicalSlug: 'docker',
    taxonomyId: 'DOCKER_K8S',
    aliases: ['docker', 'دوكر'],
    matchTokens: ['docker', 'دوكر'],
  },
  {
    canonicalSlug: 'kubernetes',
    taxonomyId: 'DOCKER_K8S',
    aliases: ['kubernetes', 'k8s', 'كوبرنيتس'],
    matchTokens: ['kubernetes', 'k8s', 'كوبرنيتس'],
  },
  {
    canonicalSlug: 'mongodb',
    taxonomyId: null,
    aliases: ['mongo', 'mongodb'],
    matchTokens: ['mongo', 'mongodb'],
  },
];
