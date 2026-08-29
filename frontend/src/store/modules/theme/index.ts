import { computed, effectScope, onScopeDispose, reactive, toRefs, watch } from 'vue';
import { usePreferredColorScheme } from '@vueuse/core';
import { defineStore } from 'pinia';
import { localStg } from '@/utils/storage';
import { createDefaultThemeSettings } from '@/theme/settings';
import {
  initThemeSettings,
  toggleAuxiliaryColorModes,
  toggleCssDarkMode,
  createThemeToken,
  addThemeCssVarsToGlobal,
  getNaiveTheme,
} from './shared';
import { getPaletteColorByNumber } from '@/utils/theme-color';

export const useThemeStore = defineStore('theme', () => {
  const scope = effectScope();

  // 获取操作系统主题偏好
  const osTheme = usePreferredColorScheme();

  // 主题设置
  const settings = reactive<App.Theme.ThemeSetting>(initThemeSettings());

  // 是否为暗黑模式（计算属性）
  const darkMode = computed(() => {
    if (settings.themeScheme === 'auto') {
      return osTheme.value === 'dark';
    }
    return settings.themeScheme === 'dark';
  });

  // 灰度模式
  const grayscaleMode = computed(() => settings.grayscale);

  // 色弱模式
  const colourWeaknessMode = computed(() => settings.colourWeakness);

  // 主题颜色
  const themeColors = computed<App.Theme.ThemeColor>(() => {
    const { themeColor, otherColor, isInfoFollowPrimary } = settings;
    return {
      primary: themeColor,
      ...otherColor,
      info: isInfoFollowPrimary ? themeColor : otherColor.info,
    };
  });

  const naiveTheme = computed(() => getNaiveTheme(themeColors.value, settings.borderRadius, settings.recommendColor));
  const settingsJson = computed(() => JSON.stringify(settings, null, 2));

  /**
   * 设置主题模式
   * @param themeScheme 'light' | 'dark' | 'auto'
   */
  function setThemeScheme(themeScheme: ThemeScheme) {
    settings.themeScheme = themeScheme;
    // 立即应用暗黑模式变化
    toggleCssDarkMode(darkMode.value);
  }

  /**
   * 切换主题模式（循环：light -> dark -> auto -> light）
   */
  function toggleThemeScheme() {
    const themeSchemes: ThemeScheme[] = ['light', 'dark', 'auto'];
    const index = themeSchemes.findIndex(item => item === settings.themeScheme);
    const nextIndex = index === themeSchemes.length - 1 ? 0 : index + 1;
    setThemeScheme(themeSchemes[nextIndex]);
  }

  /**
   * 设置灰度模式
   */
  function setGrayscale(isGrayscale: boolean) {
    settings.grayscale = isGrayscale;
    toggleAuxiliaryColorModes(isGrayscale, settings.colourWeakness);
  }

  /**
   * 设置色弱模式
   */
  function setColourWeakness(isColourWeakness: boolean) {
    settings.colourWeakness = isColourWeakness;
    toggleAuxiliaryColorModes(settings.grayscale, isColourWeakness);
  }

  function setRecommendColor(value: boolean) {
    settings.recommendColor = value;
  }

  function setInfoFollowPrimary(value: boolean) {
    settings.isInfoFollowPrimary = value;
  }

  function updateThemeColor(key: App.Theme.ThemeColorKey, color: string) {
    const colorValue = settings.recommendColor
      ? getPaletteColorByNumber(color, 500, true)
      : color;
    if (key === 'primary') {
      settings.themeColor = colorValue;
      return;
    }
    settings.otherColor[key] = colorValue;
  }

  function resetStore() {
    Object.assign(settings, createDefaultThemeSettings());
  }

  /** 缓存主题设置 */
  function cacheThemeSettings() {
    localStg.set('themeSettings', settings);
  }

  function applyUiSettings() {
    const spacing = {
      compact: { page: 12, gap: 8, control: 30 },
      comfortable: { page: 16, gap: 12, control: 34 },
      spacious: { page: 20, gap: 16, control: 38 },
    }[settings.density];
    const root = document.documentElement;
    root.style.fontSize = `${settings.fontSize}px`;
    root.style.setProperty('--page-spacing', `${spacing.page}px`);
    root.style.setProperty('--component-gap', `${spacing.gap}px`);
    root.style.setProperty('--control-height', `${spacing.control}px`);
    root.style.setProperty('--platform-radius', `${settings.borderRadius}px`);
    root.dataset.density = settings.density;
  }

  // ========== 初始化 ==========
  function init() {
    // 立即应用当前状态
    toggleCssDarkMode(darkMode.value);
    toggleAuxiliaryColorModes(grayscaleMode.value, colourWeaknessMode.value);
    
    // 立即设置 CSS 变量
    const colors = themeColors.value;
    const { lightVars, darkVars } = createThemeToken(colors, settings.recommendColor);
    addThemeCssVarsToGlobal(lightVars, darkVars);
    applyUiSettings();
  }

  // ========== 副作用监听 ==========
  scope.run(() => {
    // 监听暗黑模式变化
    watch(
      darkMode,
      (val) => {
        toggleCssDarkMode(val);
      }
    );

    // 监听灰度/色弱模式变化
    watch(
      [grayscaleMode, colourWeaknessMode],
      ([grayscale, colourWeakness]) => {
        toggleAuxiliaryColorModes(grayscale, colourWeakness);
      }
    );

    // 监听主题颜色变化，更新 CSS 变量
    watch(
      [themeColors, () => settings.recommendColor],
      ([colors]) => {
        const { lightVars, darkVars } = createThemeToken(colors, settings.recommendColor);
        addThemeCssVarsToGlobal(lightVars, darkVars);
      },
      { deep: true }
    );

    watch(
      () => [settings.fontSize, settings.density, settings.borderRadius],
      applyUiSettings,
    );

    watch(settings, cacheThemeSettings, { deep: true });
  });

  // 页面关闭时缓存设置
  window.addEventListener('beforeunload', cacheThemeSettings);

  // 清理副作用
  onScopeDispose(() => {
    scope.stop();
    window.removeEventListener('beforeunload', cacheThemeSettings);
  });

  return {
    ...toRefs(settings),
    darkMode,
    themeColors,
    naiveTheme,
    settingsJson,
    setThemeScheme,
    toggleThemeScheme,
    setGrayscale,
    setColourWeakness,
    setRecommendColor,
    setInfoFollowPrimary,
    updateThemeColor,
    resetStore,
    cacheThemeSettings,
    init
  };
});
