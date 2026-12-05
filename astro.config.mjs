import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';
import starlightLinksValidator from 'starlight-links-validator';
import markdocGrammar from './grammars/markdoc.tmLanguage.json';
import expressiveCode from 'astro-expressive-code';
import mdx from '@astrojs/mdx';

export const locales = {
	root: { label: '简体中文', lang: 'zh-CN' },
};

const NETLIFY_PREVIEW_SITE = process.env.CONTEXT !== 'production' && process.env.DEPLOY_PRIME_URL;
const site = NETLIFY_PREVIEW_SITE || 'https://airdb.wiki/';

export default defineConfig({
	site,
	base: '/rustbox/',
	trailingSlash: 'always',
	integrations: [
		expressiveCode(),
		mdx(),
		starlight({
			title: 'RustBox Docs',
			description: '安全、稳定、可定制的纯 Rust 单二进制用户态底座 — 面向 AI Agent 沙箱、云端代码执行与极简容器镜像',
			favicon: '/favicon.png',
			social: [
				{ label: 'GitHub', icon: 'github', href: 'https://github.com/airdb/rustbox' },
			],
			customCss: process.env.NO_GRADIENTS ? [] : ['./src/assets/landing.css'],
			locales,
			sidebar: [
				{
					label: '总览与快速开始',
					items: [
						{ label: '项目定位与生态全景', link: '/' },
						{ label: '快速上手与 Docker 体验', slug: 'overview/quickstart' },
						{ label: '架构决策与演进路线', slug: 'overview/roadmap' },
					],
				},
				{
					label: '系统架构',
					items: [
						{ label: '整体系统架构图', slug: 'architecture/system' },
						{ label: '多调用分发与运行时机制', slug: 'architecture/dispatch' },
						{ label: '镜像构建、裁剪与 RootFS 打包', slug: 'architecture/packaging' },
					],
				},
				{
					label: '核心子系统',
					items: [
						{ label: 'Coreutils 与文本工具', slug: 'components/coreutils-and-text' },
						{ label: '嵌入式 Shell (brush)', slug: 'components/shell' },
						{ label: 'PID 1 初始化与电源管理', slug: 'components/init' },
						{ label: '容器原生服务管理 (systemctl)', slug: 'components/systemctl' },
						{ label: '纯 Rust 包管理器 (rustbox-apt)', slug: 'components/apt' },
					],
				},
				{
					label: '核心流程与实践',
					items: [
						{ label: '按需装包与维护脚本链路', slug: 'flows/command-not-found' },
						{ label: 'AI Agent 沙箱与排障实战', slug: 'flows/sandbox-and-debug' },
					],
				},
				{
					label: '参考手册',
					items: [
						{ label: 'Applet 清单与 Cargo Features', slug: 'reference/applets-and-features' },
						{ label: '环境变量与配置文件参考', slug: 'reference/configuration' },
					],
				},
			],
			expressiveCode: { shiki: { langs: [markdocGrammar] } },
			plugins: process.env.CHECK_LINKS
				? [
						starlightLinksValidator({
							errorOnFallbackPages: false,
							errorOnInconsistentLocale: true,
						}),
					]
				: [],
		}),
	],
});
