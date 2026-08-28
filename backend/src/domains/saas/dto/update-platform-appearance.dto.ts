import { Type } from 'class-transformer';
import { IsHexColor, IsIn, IsInt, IsNumber, Max, Min } from 'class-validator';

export const NAVIGATION_MODES = ['module', 'all'] as const;
export const DENSITY_MODES = ['compact', 'comfortable', 'spacious'] as const;
export const DIALOG_STYLES = ['adaptive', 'modal', 'drawer'] as const;

export class UpdatePlatformAppearanceDto {
  @IsIn(NAVIGATION_MODES)
  navigationMode: (typeof NAVIGATION_MODES)[number];

  @IsHexColor()
  themeColor: string;

  @Type(() => Number)
  @IsInt()
  @Min(12)
  @Max(18)
  fontSize: number;

  @IsIn(DENSITY_MODES)
  density: (typeof DENSITY_MODES)[number];

  @IsIn(DIALOG_STYLES)
  dialogStyle: (typeof DIALOG_STYLES)[number];

  @Type(() => Number)
  @IsNumber()
  @Min(2)
  @Max(16)
  borderRadius: number;
}
