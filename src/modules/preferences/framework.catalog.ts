import { Specialization } from '../../shared/types/domain.types.js';

export interface FrameworkOption {
  id: string;
  specialization: Specialization;
  labelEn: string;
  labelAr: string;
  aliases: readonly string[];
  matchTokens: readonly string[];
}

type RawFrameworkEntry = readonly [
  id: string,
  labelEn: string,
  labelAr: string,
  aliases: readonly string[],
  matchTokens?: readonly string[],
];

function buildGroup(
  specialization: Specialization,
  entries: readonly RawFrameworkEntry[],
): readonly FrameworkOption[] {
  return entries.map(([id, labelEn, labelAr, aliases, matchTokens]) => ({
    id,
    specialization,
    labelEn,
    labelAr,
    aliases,
    matchTokens: matchTokens ?? aliases,
  }));
}

export const FRAMEWORK_TAXONOMY: Readonly<Record<Specialization, readonly FrameworkOption[]>> = {
  [Specialization.BACKEND]: buildGroup(Specialization.BACKEND, [
    [
      'NODEJS_TS',
      'Node.js / TS',
      'Node.js / TS',
      ['node', 'nodejs', 'node.js', 'express', 'expressjs', 'nestjs', 'nest.js', 'fastify', 'نود'],
      [
        'node',
        'nodejs',
        'node.js',
        'node js',
        'express',
        'expressjs',
        'nestjs',
        'nest.js',
        'fastify',
        'typescript',
        'typeorm',
        'prisma',
        'sequelize',
        'mongoose',
        'koa',
        'hono',
        'adonisjs',
        'deno',
        'bun',
      ],
    ],
    [
      'LARAVEL',
      'Laravel (PHP)',
      'لارافيل (Laravel)',
      ['laravel', 'php', 'symfony', 'lumen', 'لارافيل'],
    ],
    [
      'DJANGO_PYTHON',
      'Django / Python',
      'ديجانغو (Django)',
      ['django', 'python', 'drf', 'django rest', 'ديجانغو', 'بايثون'],
    ],
    ['FASTAPI', 'FastAPI', 'FastAPI', ['fastapi', 'fast api', 'uvicorn', 'فاست اي بي اي']],
    [
      'SPRING_JAVA',
      'Spring / Java',
      'Spring / Java',
      ['spring boot', 'springboot', 'java', 'spring', 'سبرينغ', 'جافا'],
      ['spring boot', 'springboot', 'java', 'hibernate'],
    ],
    [
      'DOTNET',
      '.NET / C#',
      '.NET / C#',
      ['.net', 'dotnet', 'c#', 'csharp', 'asp.net', 'aspnet', 'دوت نت', 'سي شارب'],
    ],
    ['GO', 'Go (Golang)', 'Go (Golang)', ['go', 'golang', 'gin', 'fiber', 'جولانج', 'غو']],
    ['RUST', 'Rust', 'راست (Rust)', ['rust', 'actix', 'axum', 'tokio', 'راست']],
  ]),

  [Specialization.FRONTEND]: buildGroup(Specialization.FRONTEND, [
    ['REACT', 'React', 'رياكت (React)', ['react', 'reactjs', 'react.js', 'redux', 'رياكت']],
    ['NEXTJS', 'Next.js', 'نكست (Next.js)', ['nextjs', 'next.js', 'next js', 'نكست']],
    ['ANGULAR', 'Angular', 'انجلر (Angular)', ['angular', 'angularjs', 'rxjs', 'انجلر', 'انجولار']],
    ['VUE', 'Vue.js', 'فيو (Vue.js)', ['vue', 'vuejs', 'vue.js', 'vuex', 'pinia', 'فيو']],
    ['NUXT', 'Nuxt.js', 'Nuxt.js', ['nuxt', 'nuxtjs', 'nuxt.js']],
    ['SVELTE', 'Svelte', 'Svelte', ['svelte', 'sveltekit']],
    [
      'HTML_CSS_JS',
      'HTML / CSS / JS',
      'HTML / CSS / JS',
      ['html', 'css', 'tailwind', 'tailwindcss', 'javascript', 'typescript', 'sass', 'جافاسكريبت'],
    ],
  ]),

  [Specialization.FULLSTACK]: buildGroup(Specialization.FULLSTACK, [
    ['MERN', 'MERN Stack', 'MERN Stack', ['mern', 'mern stack']],
    ['MEAN', 'MEAN Stack', 'MEAN Stack', ['mean', 'mean stack']],
    [
      'NEXTJS_FULLSTACK',
      'Next.js Full-Stack',
      'Next.js Full-Stack',
      ['next.js + prisma', 't3', 'nextjs fullstack', 'trpc', 'prisma'],
      ['next.js', 'nextjs', 't3', 'trpc', 'prisma'],
    ],
    [
      'LARAVEL_VUE_REACT',
      'Laravel + Vue/React',
      'لارافيل + Vue/React',
      ['inertia', 'livewire', 'لارافيل + رياكت', 'laravel vue', 'laravel react'],
      ['inertia', 'livewire', 'laravel', 'لارافيل'],
    ],
    [
      'DJANGO_REACT',
      'Django + React',
      'Django + React',
      ['django react', 'django + react'],
      ['django', 'react'],
    ],
    [
      'DOTNET_ANGULAR',
      '.NET + Angular',
      '.NET + Angular',
      ['dotnet angular', '.net + angular'],
      ['.net', 'asp.net', 'angular'],
    ],
    ['RAILS', 'Ruby on Rails', 'Ruby on Rails', ['rails', 'ruby on rails', 'ruby', 'روبي']],
  ]),

  [Specialization.MOBILE]: buildGroup(Specialization.MOBILE, [
    ['FLUTTER', 'Flutter / Dart', 'فلاتر (Flutter)', ['flutter', 'dart', 'فلاتر', 'دارت']],
    [
      'REACT_NATIVE',
      'React Native',
      'رياكت نيتف (React Native)',
      ['react native', 'react-native', 'expo', 'رياكت نيتف'],
    ],
    [
      'ANDROID_KOTLIN',
      'Android / Kotlin',
      'أندرويد / كوتلن',
      ['android', 'kotlin', 'jetpack compose', 'أندرويد', 'اندرويد', 'كوتلن'],
    ],
    [
      'IOS_SWIFT',
      'iOS / Swift',
      'iOS / سويفت',
      ['ios', 'swift', 'swiftui', 'xcode', 'سويفت', 'آيفون', 'ايفون'],
    ],
    ['IONIC', 'Ionic / Capacitor', 'Ionic', ['ionic', 'capacitor', 'cordova']],
  ]),

  [Specialization.DEVOPS]: buildGroup(Specialization.DEVOPS, [
    ['AWS', 'AWS', 'AWS', ['aws', 'amazon web services', 'eks', 'ec2']],
    ['AZURE', 'Microsoft Azure', 'Azure', ['azure', 'aks', 'microsoft azure']],
    ['GCP', 'Google Cloud (GCP)', 'GCP', ['gcp', 'google cloud', 'gke']],
    [
      'DOCKER_K8S',
      'Docker & K8s',
      'دوكر & Kubernetes',
      ['docker', 'kubernetes', 'k8s', 'helm', 'دوكر', 'كوبرنيتس'],
    ],
    ['TERRAFORM', 'Terraform / IaC', 'Terraform', ['terraform', 'ansible', 'pulumi', 'iac']],
    [
      'CICD_GITHUB',
      'CI/CD & GitHub Actions',
      'CI/CD',
      ['ci/cd', 'cicd', 'github actions', 'gitlab ci', 'jenkins', 'argocd'],
    ],
    ['LINUX_ADMIN', 'Linux / SRE', 'Linux / SRE', ['linux', 'sre', 'bash', 'sysadmin', 'لينكس']],
  ]),

  [Specialization.UIUX]: buildGroup(Specialization.UIUX, [
    ['FIGMA', 'Figma', 'فيجما (Figma)', ['figma', 'فيجما']],
    ['ADOBE_XD', 'Adobe XD', 'Adobe XD', ['adobe xd', 'xd']],
    ['SKETCH', 'Sketch', 'Sketch', ['sketch']],
    ['FRAMER', 'Framer', 'Framer', ['framer']],
    ['WEBFLOW', 'Webflow', 'ويب فلو (Webflow)', ['webflow', 'ويب فلو']],
    [
      'DESIGN_SYSTEMS',
      'Design Systems & UX',
      'أنظمة التصميم وتجربة المستخدم',
      ['design system', 'design systems', 'prototyping', 'wireframing', 'ux research', 'تفاعلات'],
    ],
  ]),

  [Specialization.DATA]: buildGroup(Specialization.DATA, [
    [
      'SQL_POSTGRES',
      'SQL / PostgreSQL',
      'SQL / PostgreSQL',
      ['sql', 'postgres', 'postgresql', 'mysql', 'bigquery', 'snowflake'],
    ],
    ['PYTHON_PANDAS', 'Python / Pandas', 'Python / Pandas', ['pandas', 'numpy', 'pyspark', 'etl']],
    ['POWER_BI', 'Power BI', 'باور بي آي (Power BI)', ['power bi', 'powerbi', 'dax', 'باور بي آي']],
    ['TABLEAU', 'Tableau', 'تابلو (Tableau)', ['tableau', 'تابلو']],
    [
      'SPARK_AIRFLOW',
      'Spark & Airflow',
      'Spark & Airflow',
      ['spark', 'airflow', 'kafka', 'databricks'],
    ],
    ['DBT', 'dbt & Data Warehouse', 'dbt', ['dbt', 'data warehouse', 'data build tool']],
    ['EXCEL_BI', 'Excel & BI', 'Excel & تحليل بيانات', ['excel', 'تحليل بيانات', 'google sheets']],
  ]),

  [Specialization.QA]: buildGroup(Specialization.QA, [
    ['SELENIUM', 'Selenium', 'سيلينيوم (Selenium)', ['selenium', 'webdriver', 'سيلينيوم']],
    ['CYPRESS', 'Cypress', 'سايبرس (Cypress)', ['cypress', 'سايبرس']],
    ['PLAYWRIGHT', 'Playwright', 'Playwright', ['playwright']],
    [
      'POSTMAN_API',
      'Postman & API QA',
      'Postman & API Testing',
      ['postman', 'rest assured', 'api testing', 'jmeter', 'k6'],
    ],
    ['APPIUM', 'Appium (Mobile QA)', 'Appium', ['appium', 'mobile testing']],
    [
      'MANUAL_QA',
      'Manual & Automation QA',
      'اختبار يدوي وأوتوميشن',
      ['manual testing', 'manual qa', 'test cases', 'أوتوميشن', 'اختبار يدوي'],
    ],
  ]),

  [Specialization.SECURITY]: buildGroup(Specialization.SECURITY, [
    [
      'PENTEST',
      'Pentesting',
      'اختبار الاختراق',
      ['pentest', 'penetration testing', 'burp suite', 'kali', 'اختبار اختراق'],
    ],
    ['SOC_SIEM', 'SOC / SIEM', 'SOC / SIEM', ['soc', 'siem', 'splunk', 'qradar', 'sentinel']],
    ['APPSEC', 'AppSec / OWASP', 'AppSec / OWASP', ['appsec', 'owasp', 'sast', 'dast']],
    ['CLOUD_SEC', 'Cloud Security', 'أمن سحابي', ['cloud security', 'devsecops', 'أمن سحابي']],
    ['GRC_ISO', 'GRC / ISO 27001', 'GRC / ISO 27001', ['grc', 'iso 27001', 'soc 2', 'nist']],
    [
      'NETWORK_SEC',
      'Network Security',
      'أمن الشبكات',
      ['network security', 'firewall', 'wireshark'],
    ],
  ]),

  [Specialization.AI_ENGINEER]: buildGroup(Specialization.AI_ENGINEER, [
    [
      'LLM_RAG',
      'LLMs & RAG',
      'نماذج لغوية & RAG',
      ['llm', 'rag', 'openai', 'gemini', 'vector db', 'pinecone'],
    ],
    [
      'LANGCHAIN',
      'LangChain / Agents',
      'LangChain',
      ['langchain', 'langgraph', 'llamaindex', 'crewai'],
    ],
    [
      'PYTORCH',
      'PyTorch',
      'باي تورش (PyTorch)',
      ['pytorch', 'hugging face', 'huggingface', 'باي تورش'],
    ],
    ['TENSORFLOW', 'TensorFlow', 'تنسرفلو (TensorFlow)', ['tensorflow', 'keras', 'تنسرفلو']],
    [
      'COMPUTER_VISION',
      'Computer Vision',
      'رؤية حاسوبية',
      ['computer vision', 'opencv', 'yolo', 'رؤية حاسوبية'],
    ],
    [
      'NLP',
      'NLP',
      'معالجة اللغات (NLP)',
      ['nlp', 'natural language processing', 'transformers', 'معالجة لغات'],
    ],
    ['MLOPS', 'MLOps', 'MLOps', ['mlops', 'mlflow', 'kubeflow', 'sagemaker']],
  ]),
};
