import { fontSize, type Colors } from "@aqua-eq8/client";
import { Text as NativeText, type TextProps } from "react-native";
import { useTheme } from "../theme/useTheme";

interface Props extends TextProps {
  size?: keyof typeof fontSize;
  color?: keyof Colors;
  bold?: boolean;
}

/** Text in the theme's sizes and colours. It grows with the phone's text size setting. */
export function Text({ size = "md", color = "text", bold, style, ...rest }: Props) {
  const theme = useTheme();
  return (
    <NativeText
      {...rest}
      style={[
        { color: theme[color], fontSize: fontSize[size], lineHeight: Math.round(fontSize[size] * 1.4), fontWeight: bold ? "600" : "400" },
        style,
      ]}
    />
  );
}
