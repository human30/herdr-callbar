// One picture of the conversation, as large as the window allows.
import { image } from "gpui-kit";
import { h_flex } from "gpui-base";
import { props, closeOverlay } from "herdr";

export class Picture {
  constructor(_cx) {}

  render(_cx) {
    const { path, width, height, overlay } = props();
    return h_flex().id("picture").size_full().items_center().justify_center().cursor_pointer()
      .on_click(() => closeOverlay(overlay))
      .child(image(path).w(width).h(height).rounded(12));
  }
}
