package com.fjk.remote.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.fjk.remote.R
import androidx.compose.foundation.shape.RoundedCornerShape

private val SmileySans = FontFamily(
    Font(R.font.smiley_sans, weight = FontWeight.Normal)
)

private val LxgwWenKai = FontFamily(
    Font(R.font.lxgw_wenkai, weight = FontWeight.Normal)
)

private val FjkTypography = Typography(
    displayLarge = TextStyle(
        fontFamily = SmileySans,
        fontWeight = FontWeight.Normal,
        fontSize = 34.sp,
        lineHeight = 42.sp
    ),
    displayMedium = TextStyle(
        fontFamily = SmileySans,
        fontWeight = FontWeight.Normal,
        fontSize = 30.sp,
        lineHeight = 38.sp
    ),
    displaySmall = TextStyle(
        fontFamily = SmileySans,
        fontWeight = FontWeight.Normal,
        fontSize = 26.sp,
        lineHeight = 34.sp
    ),
    headlineLarge = TextStyle(
        fontFamily = SmileySans,
        fontWeight = FontWeight.Normal,
        fontSize = 28.sp,
        lineHeight = 36.sp
    ),
    headlineMedium = TextStyle(
        fontFamily = SmileySans,
        fontWeight = FontWeight.Normal,
        fontSize = 24.sp,
        lineHeight = 32.sp
    ),
    headlineSmall = TextStyle(
        fontFamily = SmileySans,
        fontWeight = FontWeight.Normal,
        fontSize = 22.sp,
        lineHeight = 30.sp
    ),
    titleLarge = TextStyle(
        fontFamily = SmileySans,
        fontWeight = FontWeight.Normal,
        fontSize = 20.sp,
        lineHeight = 28.sp
    ),
    titleMedium = TextStyle(
        fontFamily = SmileySans,
        fontWeight = FontWeight.Normal,
        fontSize = 18.sp,
        lineHeight = 26.sp
    ),
    titleSmall = TextStyle(
        fontFamily = SmileySans,
        fontWeight = FontWeight.Normal,
        fontSize = 16.sp,
        lineHeight = 22.sp
    ),
    bodyLarge = TextStyle(
        fontFamily = LxgwWenKai,
        fontWeight = FontWeight.Normal,
        fontSize = 16.sp,
        lineHeight = 26.sp
    ),
    bodyMedium = TextStyle(
        fontFamily = LxgwWenKai,
        fontWeight = FontWeight.Normal,
        fontSize = 14.sp,
        lineHeight = 22.sp
    ),
    bodySmall = TextStyle(
        fontFamily = LxgwWenKai,
        fontWeight = FontWeight.Normal,
        fontSize = 12.sp,
        lineHeight = 18.sp
    ),
    labelLarge = TextStyle(
        fontFamily = SmileySans,
        fontWeight = FontWeight.Normal,
        fontSize = 14.sp,
        lineHeight = 20.sp
    ),
    labelMedium = TextStyle(
        fontFamily = LxgwWenKai,
        fontWeight = FontWeight.Normal,
        fontSize = 12.sp,
        lineHeight = 18.sp
    ),
    labelSmall = TextStyle(
        fontFamily = LxgwWenKai,
        fontWeight = FontWeight.Normal,
        fontSize = 11.sp,
        lineHeight = 16.sp
    )
)

private val FjkShapes = Shapes(
    small = RoundedCornerShape(12.dp),
    medium = RoundedCornerShape(18.dp),
    large = RoundedCornerShape(24.dp)
)

private val LightColorScheme = lightColorScheme(
    primary = FjkTokens.Light.primary,
    onPrimary = FjkTokens.Light.onPrimary,
    primaryContainer = FjkTokens.Light.primaryContainer,
    onPrimaryContainer = FjkTokens.Light.onPrimaryContainer,
    secondary = FjkTokens.Light.secondary,
    onSecondary = FjkTokens.Light.onSecondary,
    secondaryContainer = FjkTokens.Light.secondaryContainer,
    onSecondaryContainer = FjkTokens.Light.onSecondaryContainer,
    tertiary = FjkTokens.Light.tertiary,
    onTertiary = FjkTokens.Light.onTertiary,
    tertiaryContainer = FjkTokens.Light.tertiaryContainer,
    onTertiaryContainer = FjkTokens.Light.onTertiaryContainer,
    background = FjkTokens.Light.background,
    onBackground = FjkTokens.Light.onBackground,
    surface = FjkTokens.Light.surface,
    onSurface = FjkTokens.Light.onSurface,
    surfaceVariant = FjkTokens.Light.surfaceVariant,
    onSurfaceVariant = FjkTokens.Light.onSurfaceVariant,
    error = FjkTokens.Light.error,
    onError = FjkTokens.Light.onError,
    errorContainer = FjkTokens.Light.errorContainer,
    onErrorContainer = FjkTokens.Light.onErrorContainer,
    outline = FjkTokens.Light.outline,
    outlineVariant = FjkTokens.Light.outlineVariant,
    inverseSurface = FjkTokens.Light.inverseSurface,
    inverseOnSurface = FjkTokens.Light.inverseOnSurface,
    inversePrimary = FjkTokens.Light.inversePrimary,
    scrim = FjkTokens.Light.scrim,
    surfaceTint = FjkTokens.Light.surfaceTint
)

private val DarkColorScheme = darkColorScheme(
    primary = FjkTokens.Dark.primary,
    onPrimary = FjkTokens.Dark.onPrimary,
    primaryContainer = FjkTokens.Dark.primaryContainer,
    onPrimaryContainer = FjkTokens.Dark.onPrimaryContainer,
    secondary = FjkTokens.Dark.secondary,
    onSecondary = FjkTokens.Dark.onSecondary,
    secondaryContainer = FjkTokens.Dark.secondaryContainer,
    onSecondaryContainer = FjkTokens.Dark.onSecondaryContainer,
    tertiary = FjkTokens.Dark.tertiary,
    onTertiary = FjkTokens.Dark.onTertiary,
    tertiaryContainer = FjkTokens.Dark.tertiaryContainer,
    onTertiaryContainer = FjkTokens.Dark.onTertiaryContainer,
    background = FjkTokens.Dark.background,
    onBackground = FjkTokens.Dark.onBackground,
    surface = FjkTokens.Dark.surface,
    onSurface = FjkTokens.Dark.onSurface,
    surfaceVariant = FjkTokens.Dark.surfaceVariant,
    onSurfaceVariant = FjkTokens.Dark.onSurfaceVariant,
    error = FjkTokens.Dark.error,
    onError = FjkTokens.Dark.onError,
    errorContainer = FjkTokens.Dark.errorContainer,
    onErrorContainer = FjkTokens.Dark.onErrorContainer,
    outline = FjkTokens.Dark.outline,
    outlineVariant = FjkTokens.Dark.outlineVariant,
    inverseSurface = FjkTokens.Dark.inverseSurface,
    inverseOnSurface = FjkTokens.Dark.inverseOnSurface,
    inversePrimary = FjkTokens.Dark.inversePrimary,
    scrim = FjkTokens.Dark.scrim,
    surfaceTint = FjkTokens.Dark.surfaceTint
)

private fun lightExtraColors() = FjkExtraColors(
    success = FjkTokens.Light.success,
    onSuccess = FjkTokens.Light.onSuccess,
    successContainer = FjkTokens.Light.successContainer,
    onSuccessContainer = FjkTokens.Light.onSuccessContainer,
    warning = FjkTokens.Light.warning,
    onWarning = FjkTokens.Light.onWarning,
    warningContainer = FjkTokens.Light.warningContainer,
    onWarningContainer = FjkTokens.Light.onWarningContainer,
    danger = FjkTokens.Light.danger,
    onDanger = FjkTokens.Light.onDanger,
    dangerContainer = FjkTokens.Light.dangerContainer,
    onDangerContainer = FjkTokens.Light.onDangerContainer,
    bubbleUser = FjkTokens.Light.bubbleUser,
    bubbleAssistant = FjkTokens.Light.bubbleAssistant
)

private fun darkExtraColors() = FjkExtraColors(
    success = FjkTokens.Dark.success,
    onSuccess = FjkTokens.Dark.onSuccess,
    successContainer = FjkTokens.Dark.successContainer,
    onSuccessContainer = FjkTokens.Dark.onSuccessContainer,
    warning = FjkTokens.Dark.warning,
    onWarning = FjkTokens.Dark.onWarning,
    warningContainer = FjkTokens.Dark.warningContainer,
    onWarningContainer = FjkTokens.Dark.onWarningContainer,
    danger = FjkTokens.Dark.danger,
    onDanger = FjkTokens.Dark.onDanger,
    dangerContainer = FjkTokens.Dark.dangerContainer,
    onDangerContainer = FjkTokens.Dark.onDangerContainer,
    bubbleUser = FjkTokens.Dark.bubbleUser,
    bubbleAssistant = FjkTokens.Dark.bubbleAssistant
)

@Composable
fun FjkTheme(
    darkTheme: Boolean = isSystemInDarkTheme(),
    content: @Composable () -> Unit
) {
    val colorScheme = if (darkTheme) DarkColorScheme else LightColorScheme
    val extraColors = if (darkTheme) darkExtraColors() else lightExtraColors()

    CompositionLocalProvider(LocalFjkExtraColors provides extraColors) {
        MaterialTheme(
            colorScheme = colorScheme,
            typography = FjkTypography,
            shapes = FjkShapes,
            content = content
        )
    }
}
