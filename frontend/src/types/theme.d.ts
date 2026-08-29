/** 主题模式 */
declare type ThemeScheme = 'light' | 'dark' | 'auto';
declare type ThemeLayoutMode = 'vertical' | 'vertical-mix';
declare type ThemeScrollMode = 'content' | 'wrapper';
declare type ThemePageAnimationMode = 'fade' | 'fade-slide' | 'fade-bottom' | 'fade-scale';
declare type ThemeDensity = 'compact' | 'comfortable' | 'spacious';
declare type ThemeDialogStyle = 'adaptive' | 'modal' | 'drawer';

declare namespace App {
  namespace Theme {
    interface ThemeSetting {
      /** 主题模式 */
      themeScheme: ThemeScheme;
      /** 灰度模式 */
      grayscale: boolean;
      /** 色弱模式 */
      colourWeakness: boolean;
      /** 根据主色生成推荐功能色 */
      recommendColor: boolean;
      /** 信息色跟随主色 */
      isInfoFollowPrimary: boolean;
      /** 主题色 */
      themeColor: string;
      /** 其他颜色 */
      otherColor: OtherColor;
      /** 页面规格 */
      fontSize: number;
      density: ThemeDensity;
      dialogStyle: ThemeDialogStyle;
      borderRadius: number;
      /** 布局设置 */
      layout: {
        mode: ThemeLayoutMode;
        scrollMode: ThemeScrollMode;
      };
      page: {
        animate: boolean;
        animateMode: ThemePageAnimationMode;
      };
      header: {
        height: number;
        breadcrumb: {
          visible: boolean;
          showIcon: boolean;
        };
      };
      tab: {
        visible: boolean;
        cache: boolean;
      };
      fixedHeaderAndTab: boolean;
      sider: {
        inverted: boolean;
        width: number;
        collapsedWidth: number;
        mixWidth: number;
        mixChildMenuWidth: number;
      };
      watermark: {
        visible: boolean;
        text: string;
      };
      /** Token 配置 */
      tokens: {
        light: ThemeToken;
        dark?: Partial<ThemeToken>;
      };
    }

    interface OtherColor {
      info: string;
      success: string;
      warning: string;
      error: string;
    }

    interface ThemeColor {
      primary: string;
      info: string;
      success: string;
      warning: string;
      error: string;
    }

    type ThemeColorKey = keyof ThemeColor;

    interface ThemeToken {
      colors: {
        container: string;
        layout: string;
        inverted: string;
        'base-text': string;
      };
      boxShadow: {
        header: string;
        sider: string;
        tab: string;
      };
    }
  }
}
