package com.fjk.remote.theme

import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp

/**
 * Design tokens for the FJK Android client.
 * Keep screen-level dimensions and semantic colors here instead of scattering literals.
 */
object FjkTokens {
    object Spacing {
        val xxs = 4.dp
        val xs = 8.dp
        val sm = 12.dp
        val md = 16.dp
        val lg = 20.dp
        val xl = 24.dp
        val xxl = 32.dp
        val xxxl = 40.dp
    }

    object Radius {
        val card = 24.dp
        val panel = 20.dp
        val button = 18.dp
        val bubble = 22.dp
        val field = 18.dp
        val pill = 999.dp
    }

    object Size {
        val buttonHeight = 52.dp
        val connectButtonHeight = 54.dp
        val brandMark = 42.dp
        val messageMaxWidthFraction = 0.88f
        val logPanelMaxHeight = 220.dp
    }

    object Motion {
        const val messageEnterMs = 200
        const val pageEnterMs = 220
        const val pressInMs = 90
        const val pressOutMs = 120
        const val statusColorMs = 180
        const val initialSkeletonMs = 250L
        const val pressedScale = 0.97f
        val messageOffset = Spacing.xs
    }

    object Skeleton {
        const val rows = 3
        const val titleWidth = 0.62f
        const val subtitleWidth = 0.84f
    }

    object Light {
        val primary = Color(0xFFA94770)
        val onPrimary = Color(0xFFFFFFFF)
        val primaryContainer = Color(0xFFF7DCE7)
        val onPrimaryContainer = Color(0xFF4A1D31)

        val secondary = Color(0xFF806477)
        val onSecondary = Color(0xFFFFFFFF)
        val secondaryContainer = Color(0xFFF0E2E9)
        val onSecondaryContainer = Color(0xFF382A33)

        val tertiary = Color(0xFF6F719A)
        val onTertiary = Color(0xFFFFFFFF)
        val tertiaryContainer = Color(0xFFE8E7F6)
        val onTertiaryContainer = Color(0xFF272844)

        val background = Color(0xFFFFF8FA)
        val onBackground = Color(0xFF30242B)
        val surface = Color(0xFFFFFCFD)
        val onSurface = Color(0xFF30242B)
        val surfaceVariant = Color(0xFFF4E8ED)
        val onSurfaceVariant = Color(0xFF665660)
        val outline = Color(0xFF9D8792)
        val outlineVariant = Color(0xFFE5D4DC)

        val error = Color(0xFFB3263E)
        val onError = Color(0xFFFFFFFF)
        val errorContainer = Color(0xFFFCE1E5)
        val onErrorContainer = Color(0xFF541B28)

        val inverseSurface = Color(0xFF3B2B34)
        val inverseOnSurface = Color(0xFFFFF0F5)
        val inversePrimary = Color(0xFFF2B4CC)
        val scrim = Color(0x52000000)
        val surfaceTint = primary

        val success = Color(0xFF286B4F)
        val onSuccess = Color(0xFFFFFFFF)
        val successContainer = Color(0xFFDDF2E5)
        val onSuccessContainer = Color(0xFF143D2B)

        val warning = Color(0xFF80530B)
        val onWarning = Color(0xFFFFFFFF)
        val warningContainer = Color(0xFFFFF0D1)
        val onWarningContainer = Color(0xFF4B3107)

        val danger = Color(0xFFA52236)
        val onDanger = Color(0xFFFFFFFF)
        val dangerContainer = Color(0xFFFBE1E5)
        val onDangerContainer = Color(0xFF501923)

        val bubbleUser = Color(0xFFF4DCE7)
        val bubbleAssistant = Color(0xFFFFFFFF)
    }

    object Dark {
        val primary = Color(0xFFF2A8C6)
        val onPrimary = Color(0xFF4D1E34)
        val primaryContainer = Color(0xFF713B54)
        val onPrimaryContainer = Color(0xFFFFE0EC)

        val secondary = Color(0xFFD7B8C7)
        val onSecondary = Color(0xFF3B2832)
        val secondaryContainer = Color(0xFF59414D)
        val onSecondaryContainer = Color(0xFFF5DCE7)

        val tertiary = Color(0xFFC4C0F1)
        val onTertiary = Color(0xFF302E55)
        val tertiaryContainer = Color(0xFF48456F)
        val onTertiaryContainer = Color(0xFFE6E2FF)

        val background = Color(0xFF171116)
        val onBackground = Color(0xFFF4E8EE)
        val surface = Color(0xFF211920)
        val onSurface = Color(0xFFF4E8EE)
        val surfaceVariant = Color(0xFF3B2D36)
        val onSurfaceVariant = Color(0xFFE1CBD5)
        val outline = Color(0xFFB69EAA)
        val outlineVariant = Color(0xFF624B58)

        val error = Color(0xFFFFB4AB)
        val onError = Color(0xFF690005)
        val errorContainer = Color(0xFF93000A)
        val onErrorContainer = Color(0xFFFFDAD6)

        val inverseSurface = Color(0xFFF4E8EE)
        val inverseOnSurface = Color(0xFF3B2D36)
        val inversePrimary = Color(0xFF8E4C68)
        val scrim = Color(0x99000000)
        val surfaceTint = primary

        val success = Color(0xFF91DDB5)
        val onSuccess = Color(0xFF143D2B)
        val successContainer = Color(0xFF234A39)
        val onSuccessContainer = Color(0xFFC2F2D6)

        val warning = Color(0xFFF2C777)
        val onWarning = Color(0xFF4B3107)
        val warningContainer = Color(0xFF51401E)
        val onWarningContainer = Color(0xFFFFE6B0)

        val danger = Color(0xFFFF9EAA)
        val onDanger = Color(0xFF501923)
        val dangerContainer = Color(0xFF5B2932)
        val onDangerContainer = Color(0xFFFFD9DE)

        val bubbleUser = Color(0xFF563448)
        val bubbleAssistant = Color(0xFF30252D)
    }
}

data class FjkExtraColors(
    val success: Color,
    val onSuccess: Color,
    val successContainer: Color,
    val onSuccessContainer: Color,
    val warning: Color,
    val onWarning: Color,
    val warningContainer: Color,
    val onWarningContainer: Color,
    val danger: Color,
    val onDanger: Color,
    val dangerContainer: Color,
    val onDangerContainer: Color,
    val bubbleUser: Color,
    val bubbleAssistant: Color
)

val LocalFjkExtraColors = staticCompositionLocalOf {
    FjkExtraColors(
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
}
