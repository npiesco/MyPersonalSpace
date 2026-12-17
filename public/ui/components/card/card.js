import * as runtime from "../../runtime.js";
import { contentSlots } from "../../shared/contentSlots.js";
import { domState } from "../../shared/domState.js";
import { badgeDefinition } from "../badge/badge.js";

const defaults = Object.freeze({
  badge: null,
  body: "Card content",
  eyebrow: "",
  href: "",
  meta: "",
  title: "Card",
});

export const cardDefinition = {
  defaults,
  mount(container, initialProps = {}) {
    const document = container.ownerDocument;
    const header = document.createElement("div");
    const eyebrow = document.createElement("p");
    const badgeHost = document.createElement("span");
    const title = document.createElement("h3");
    const body = document.createElement("div");
    const meta = document.createElement("small");
    let props = { ...defaults, ...initialProps };
    let article = null;
    let badgeMounted = false;

    header.className = "vui-card-header";
    eyebrow.className = "vui-card-eyebrow";
    badgeHost.className = "vui-card-badge";
    body.className = "vui-card-body";
    body.dataset.vuiSlot = "body";
    meta.className = "vui-card-meta";
    header.append(eyebrow, badgeHost);

    function createArticle() {
      const nextArticle = document.createElement(
        props.href ? "a" : "article",
      );
      nextArticle.className = "vui-card";
      nextArticle.append(header, title, body, meta);
      return nextArticle;
    }

    function ensureArticle() {
      const desiredTag = props.href ? "A" : "ARTICLE";
      if (article?.tagName === desiredTag) return;
      const nextArticle = createArticle();
      if (article) {
        article.replaceWith(nextArticle);
      } else {
        container.replaceChildren(nextArticle);
      }
      article = nextArticle;
    }

    function renderBadge() {
      badgeHost.hidden = !props.badge;
      if (!props.badge) {
        if (badgeMounted) {
          runtime.unmount(badgeHost);
          badgeMounted = false;
        }
        return;
      }
      if (badgeMounted) {
        runtime.update(badgeHost, props.badge);
      } else {
        runtime.mount(badgeDefinition, badgeHost, props.badge);
        badgeMounted = true;
      }
    }

    function applyContent(candidate) {
      const content = contentSlots.prepareAll([[body, candidate.body]], container);
      contentSlots.commit(content);
    }

    function render() {
      ensureArticle();
      if (props.href) {
        article.href = props.href;
      }
      eyebrow.hidden = !props.eyebrow;
      meta.hidden = !props.meta;
      domState.setText(eyebrow, props.eyebrow);
      domState.setText(title, props.title);
      domState.setText(meta, props.meta);
      renderBadge();
    }

    applyContent(props);
    render();
    return {
      update(nextProps = {}) {
        const candidate = { ...props, ...nextProps };
        applyContent(candidate);
        props = candidate;
        render();
      },
      destroy() {
        if (badgeMounted) {
          runtime.unmount(badgeHost);
        }
        contentSlots.release(body);
        container.replaceChildren();
      },
    };
  },
};
