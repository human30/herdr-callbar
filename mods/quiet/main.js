// Quiet: an agent's conversation as a page to read, for herdr-app's `quiet` layout. One mod draws
// all its parts, and the layout says which part a block is.
import { View } from "gpui-kit";
import { props } from "herdr";
import { Side, Brand, Start } from "./side.js";
import { Head } from "./head.js";
import { Page } from "./page.js";
import { Picture } from "./picture.js";

const PARTS = { page: Page, side: Side, brand: Brand, head: Head, start: Start, picture: Picture };

export default class Quiet extends View {
  init(_props, cx) { this.part = new (PARTS[props()?.part] ?? Page)(cx); }
  render(cx) { return this.part.render(cx); }
}
