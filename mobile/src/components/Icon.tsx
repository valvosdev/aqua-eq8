import type { IconName } from "@aqua-eq8/client";
import { Image, type ColorValue, type ImageSourcePropType } from "react-native";
import flower from "../../assets/icons/flower.png";
import garden from "../../assets/icons/garden.png";
import grass from "../../assets/icons/grass.png";
import hide from "../../assets/icons/hide.png";
import home from "../../assets/icons/home.png";
import off from "../../assets/icons/off.png";
import profile from "../../assets/icons/profile.png";
import schedule from "../../assets/icons/schedule.png";
import show from "../../assets/icons/show.png";
import sprout from "../../assets/icons/sprout.png";
import tree from "../../assets/icons/tree.png";
import unknown from "../../assets/icons/unknown.png";
import valve from "../../assets/icons/valve.png";
import vegetables from "../../assets/icons/vegetables.png";
import wait from "../../assets/icons/wait.png";
import water from "../../assets/icons/water.png";

// Drawn by brand/build.py from the shapes in the shared package.
const sources: Record<IconName, ImageSourcePropType> = {
  flower, garden, grass, hide, home, off, profile, schedule, show, sprout, tree, unknown, valve, vegetables, wait, water,
};

/** Decoration: the word is next to it, or the label of the button around it. */
export function Icon({ name, size, color }: { name: IconName; size: number; color: ColorValue }) {
  return (
    <Image source={sources[name]} style={{ width: size, height: size, tintColor: color }} accessible={false} accessibilityElementsHidden importantForAccessibility="no" />
  );
}
