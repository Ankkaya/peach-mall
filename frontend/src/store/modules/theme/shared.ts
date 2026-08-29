import type { GlobalThemeOverrides } from 'naive-ui';
import { DARK_CLASS } from '@/constants/app';
import { toggleHtmlClass } from '@/utils/common';
import { localStg } from '@/utils/storage';
import { createDefaultThemeSettings } from '@/theme/settings';
import { addColorAlpha, getColorPalette, getPaletteColorByNumber } from '@/utils/theme-color';

const THEME_SETTINGS_VERSION = 2;

/** 初始化主题设置 */
export function initThemeSettings(): App.Theme.ThemeSetting {
  const localSettings = localStg.get<App.Theme.ThemeSetting>('themeSettings');
  const defaults = createDefaultThemeSettings();
  const isLegacySettings = localStg.get<number>('themeSettingsVersion') !== THEME_SETTINGS_VERSION;
  localStg.set('themeSettingsVersion', THEME_SETTINGS_VERSION);
  if (!localSettings) return defaults;

  return {
    ...defaults,
    ...localSettings,
    otherColor: { ...defaults.otherColor, ...localSettings.otherColor },
    layout: {
      ...defaults.layout,
      ...localSettings.layout,
      mode: !isLegacySettings && localSettings.layout?.mode === 'vertical-mix' ? 'vertical-mix' : 'vertical',
    },
    page: { ...defaults.page, ...localSettings.page },
    header: {
      ...defaults.header,
      ...localSettings.header,
      breadcrumb: { ...defaults.header.breadcrumb, ...localSettings.header?.breadcrumb },
    },
    tab: {
      visible: localSettings.tab?.visible ?? defaults.tab.visible,
      cache: localSettings.tab?.cache ?? defaults.tab.cache,
    },
    sider: {
      inverted: localSettings.sider?.inverted ?? defaults.sider.inverted,
      width: localSettings.sider?.width ?? defaults.sider.width,
      collapsedWidth: localSettings.sider?.collapsedWidth ?? defaults.sider.collapsedWidth,
      mixWidth: localSettings.sider?.mixWidth ?? defaults.sider.mixWidth,
      mixChildMenuWidth: localSettings.sider?.mixChildMenuWidth ?? defaults.sider.mixChildMenuWidth,
    },
    watermark: { ...defaults.watermark, ...localSettings.watermark },
    tokens: {
      light: {
        colors: { ...defaults.tokens.light.colors, ...localSettings.tokens?.light?.colors },
        boxShadow: { ...defaults.tokens.light.boxShadow, ...localSettings.tokens?.light?.boxShadow },
      },
      dark: {
        colors: {
          ...defaults.tokens.light.colors,
          ...defaults.tokens.dark?.colors,
          ...localSettings.tokens?.dark?.colors,
        },
        boxShadow: {
          ...defaults.tokens.light.boxShadow,
          ...defaults.tokens.dark?.boxShadow,
          ...localSettings.tokens?.dark?.boxShadow,
        },
      },
    },
  };
}

/** 切换 CSS 暗黑模式 */
export function toggleCssDarkMode(darkMode = false) {
  const { add, remove } = toggleHtmlClass(DARK_CLASS);
  if (darkMode) {
    add();
  } else {
    remove();
  }
}

/** 切换辅助颜色模式（灰度/色弱） */
export function toggleAuxiliaryColorModes(
  grayscaleMode = false,
  colourWeakness = false
) {
  const htmlElement = document.documentElement;
  htmlElement.style.filter = [
    grayscaleMode ? 'grayscale(100%)' : '',
    colourWeakness ? 'invert(80%)' : ''
  ].filter(Boolean).join(' ');
}

/**
 * 将 Hex 颜色转换为 RGB 分量
 * @param hex 十六进制颜色值，如 #18A058
 * @returns RGB 分量数组，如 [24, 160, 88]
 */
function hexToRgb(hex: string): [number, number, number] {
  const cleanHex = hex.replace('#', '');
  const r = parseInt(cleanHex.substring(0, 2), 16);
  const g = parseInt(cleanHex.substring(2, 4), 16);
  const b = parseInt(cleanHex.substring(4, 6), 16);
  return [r, g, b];
}

/**
 * 生成主题色的色阶
 * @param hex 主题色 hex 值
 * @returns 色阶映射对象
 */
function generateColorPalette(hex: string, recommended = false): Record<number, string> {
  return Object.fromEntries(
    [...getColorPalette(hex, recommended)].map(([number, color]) => [number, hexToRgbVar(color)]),
  );
}

/**
 * 将 hex 颜色转换为 RGB 分量字符串
 * @param hex 十六进制颜色值
 * @returns RGB 分量字符串，如 "24 160 88"
 */
function hexToRgbVar(hex: string): string {
  const [r, g, b] = hexToRgb(hex);
  return `${r} ${g} ${b}`;
}

/**
 * 创建主题 Token（CSS 变量值）
 * @param colors 主题颜色配置
 * @returns 亮色和暗色主题 token
 */
export function createThemeToken(colors: App.Theme.ThemeColor, recommended = false) {
  const { light, dark } = createDefaultThemeSettings().tokens;
  const colorKeys = Object.keys(colors) as App.Theme.ThemeColorKey[];
  const palettes = Object.fromEntries(
    colorKeys.map(key => [key, generateColorPalette(colors[key], recommended)]),
  ) as Record<App.Theme.ThemeColorKey, Record<number, string>>;
  const paletteVars = Object.fromEntries(
    colorKeys.flatMap(key => {
      const palette = palettes[key];
      return [
        [`--${key}-color`, palette[500]],
        ...Object.entries(palette).map(([number, value]) => [`--${key}-${number}-color`, value]),
      ];
    }),
  );

  // 构建 CSS 变量对象
  const buildCssVars = (isDark = false) => {
    const tokenSource = isDark ? { ...light, ...dark } : light;
    
    return {
      // 与参考项目一致：主色和四种功能色都生成 50-950 完整色阶
      ...paletteVars,
      
      // 进度条颜色（使用主题色）
      '--nprogress-color': palettes.primary[500],
      
      // 背景色
      '--container-bg-color': tokenSource.colors.container,
      '--layout-bg-color': tokenSource.colors.layout,
      '--inverted-bg-color': tokenSource.colors.inverted,
      '--base-text-color': tokenSource.colors['base-text'],
      
      // 阴影
      '--header-box-shadow': tokenSource.boxShadow.header,
      '--sider-box-shadow': tokenSource.boxShadow.sider,
      '--tab-box-shadow': tokenSource.boxShadow.tab,
    };
  };

  const lightVars = buildCssVars(false);
  const darkVars = buildCssVars(true);

  return { lightVars, darkVars };
}

/**
 * 添加主题 CSS 变量到全局
 * @param lightVars 亮色主题变量
 * @param darkVars 暗色主题变量
 */
export function addThemeCssVarsToGlobal(
  lightVars: Record<string, string>,
  darkVars: Record<string, string>
) {
  // 生成 CSS 字符串
  const generateCssBlock = (vars: Record<string, string>) => {
    return Object.entries(vars)
      .map(([key, value]) => `${key}: ${value}`)
      .join(';');
  };

  const css = `
    :root { ${generateCssBlock(lightVars)} }
    html.dark { ${generateCssBlock(darkVars)} }
  `;

  // 插入到 document.head
  const styleId = 'theme-css-vars';
  let style = document.getElementById(styleId) as HTMLStyleElement | null;
  
  if (!style) {
    style = document.createElement('style');
    style.id = styleId;
    document.head.appendChild(style);
  }
  
  style.textContent = css;
}

// ==================== Naive UI 主题配置 ====================

type NaiveColorScene = '' | 'Suppl' | 'Hover' | 'Pressed' | 'Active';
type NaiveColorKey = `${keyof App.Theme.ThemeColor}Color${NaiveColorScene}`;
type NaiveThemeColor = Partial<Record<NaiveColorKey, string>>;

/**
 * 获取 Naive UI 颜色配置
 * @param colors 主题颜色
 * @returns Naive UI 主题颜色配置
 */
function getNaiveThemeColors(colors: App.Theme.ThemeColor, recommended = false): NaiveThemeColor {
  // 定义颜色场景处理器
  const colorActions: { scene: NaiveColorScene; handler: (color: string) => string }[] = [
    { scene: '', handler: (color) => color },                                    // 基础色
    { scene: 'Suppl', handler: (color) => color },                               // 补充色
    { scene: 'Hover', handler: (color) => getPaletteColorByNumber(color, 500, recommended) },
    { scene: 'Pressed', handler: (color) => getPaletteColorByNumber(color, 700, recommended) },
    { scene: 'Active', handler: (color) => addColorAlpha(color, 0.1) }           // 激活色（带透明度）
  ];

  const themeColors: NaiveThemeColor = {};

  // 为每种主题色生成各场景颜色
  (Object.keys(colors) as Array<keyof App.Theme.ThemeColor>).forEach((colorType) => {
    const colorValue = colors[colorType];
    colorActions.forEach((action) => {
      const colorKey: NaiveColorKey = `${colorType}Color${action.scene}`;
      themeColors[colorKey] = action.handler(colorValue);
    });
  });

  return themeColors;
}

/**
 * 获取 Naive UI 主题配置
 * @param colors 主题颜色
 * @returns GlobalThemeOverrides 配置对象
 */
export function getNaiveTheme(colors: App.Theme.ThemeColor, borderRadius = 8, recommended = false): GlobalThemeOverrides {
  const { primary: colorLoading } = colors;
  const radius = `${borderRadius}px`;
  const smallRadius = `${Math.max(2, borderRadius - 2)}px`;

  const theme: GlobalThemeOverrides = {
    // 通用配置（颜色、圆角）
    common: {
      ...getNaiveThemeColors(colors, recommended),
      borderRadius: radius,
      borderRadiusSmall: smallRadius,
    },
    
    // 加载条颜色
    LoadingBar: {
      colorLoading
    },
    
    // 标签圆角
    Tag: {
      borderRadius: smallRadius
    },
    
    // 按钮主色文字（确保白色）
    Button: {
      textColorPrimary: '#ffffff',
      textColorInfo: '#ffffff',
      textColorSuccess: '#ffffff',
      textColorWarning: '#ffffff',
      textColorError: '#ffffff',
    },
    
    // 卡片圆角
    Card: {
      borderRadius: radius
    },
    
    // 模态框圆角
    Modal: {
      borderRadius: radius
    },
    
    // 抽屉圆角
    Drawer: {
      borderRadius: radius
    },
    
    // 输入框
    Input: {
      borderRadius: smallRadius
    },
    
    // 选择器
    Select: {
      borderRadius: smallRadius
    }
  };
  return theme;
}
