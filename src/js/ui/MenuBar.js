/**
 * @class MenuBar
 * @category UI Classes
 * @summary Desktop-style top menu bar with dropdown submenus
 * @constructor
 * @param {object} [config={}] - Menu bar configuration
 * @param {number} [config.height=10] - Bar height in pixels
 * @param {boolean} [config.autoHide=true] - Hide bar when pointer leaves top zone and no menu is active
 * @param {number} [config.showDelay=180] - Delay in ms before showing after pointer enters top zone
 * @param {number} [config.hideTimeout=350] - Delay in ms before hiding after pointer leaves
 * @param {boolean} [config.visibleOnStart=false] - Whether bar is visible at creation
 * @param {number} [config.paddingLeft=2] - Left padding inside dropdown labels
 * @param {number} [config.paddingRight=2] - Right padding inside dropdown labels
 * @param {number} [config.charWidth=5] - Approximate character width used for menu width calculation
 * @param {Function|null} [config.onRefresh=null] - Callback invoked before opening a section to refresh items
 */
class MenuBar extends Phaser.Graphics {
  /**
   * Creates the menu bar, layers, blocker, and initial visibility state.
   * @param {object} [config={}] - Configuration overrides.
   */
  constructor(config = {}) {
    super(game, 0, 0);
    /** @type {object} Normalized menu bar configuration. */
    this.config = {
      height: 10,
      autoHide: true,
      showDelay: 180,
      hideTimeout: 350,
      visibleOnStart: false,
      paddingLeft: 2,
      paddingRight: 2,
      charWidth: 5,
      onRefresh: null,
      ...config
    };
    /** @type {number} Current menu bar height in pixels. */
    this.barHeight = this.config.height;
    /** @type {Array<object>} Top-level sections displayed in the bar. */
    this.sections = [];
    /** @type {Array<object>} Open dropdown path from root to deepest submenu. */
    this.openPath = []; // [{container,highlight,bounds,itemRects,level,_parentItem}]
    /** @type {boolean} Whether any dropdown menu is currently open. */
    this.active = false;
    /** @type {number} Accumulated ms pointer has remained in show zone. */
    this._showTimer = 0;
    /** @type {number} Accumulated ms pointer has remained outside hide conditions. */
    this._hideTimer = 0;
    /** @type {boolean} Intended visibility state (shown/hidden) independent of tween completion. */
    this._visibleState = !!this.config.visibleOnStart;
    /** @type {?Phaser.Tween} Active show/hide tween. */
    this._tween = null;
    /** @type {?object} Dropdown item currently pressed on pointer down. */
    this._pressedItem = null;
    /** @type {number} Section index currently pressed on pointer down, or -1. */
    this._pressedSection = -1;
    /** @type {Array<object>} Hit areas for visible top-level sections. */
    this._sectionHitAreas = [];

    this.y = this._visibleState ? 0 : -this.barHeight;
    this.alpha = this._visibleState ? 1 : 0;
    this.visible = this._visibleState;

    this.bg = game.add.graphics(0, 0);
    this.addChild(this.bg);
    this.labelsLayer = game.add.sprite(0, 0);
    this.addChild(this.labelsLayer);
    this.menusLayer = game.add.sprite(0, 0);
    this.addChild(this.menusLayer);

    /** @type {Phaser.Sprite} Fullscreen invisible input blocker placed below menu visuals. */
    this.blocker = game.add.sprite(0, 0, null);
    this.blocker.width = game.width;
    this.blocker.height = game.height;
    const blockerGfx = game.add.graphics(0, 0);
    blockerGfx.beginFill(0x000000, 0);
    blockerGfx.drawRect(0, 0, game.width, game.height);
    blockerGfx.endFill();
    this.blocker.addChild(blockerGfx);
    this.blocker.inputEnabled = true;
    this.blocker.visible = true;
    this.addChildAt(this.blocker, 0);

    this._drawBar();
    game.add.existing(this);
  }

  /**
   * Replaces all top-level menu sections.
   * @param {Array<object>} sections - Section definitions with id/label/items/condition.
   */
  setSections(sections) {
    this.sections = (sections || []).map(s => this._normalizeSection(s));
    this._layoutSections();
  }

  /**
   * Normalizes a section definition into the internal menu bar format.
   * @param {object} [section={}] - Raw section definition
   * @returns {object} Normalized section object
   */
  _normalizeSection(s = {}) {
    return {
      id: s.id != null ? String(s.id) : null,
      label: s.label,
      items: Array.isArray(s.items) ? s.items.map(it => this._normalizeItem(it)) : [],
      condition: s.condition,
      hidden: !!s.hidden,
      text: null, x: 0, width: 0
    };
  }

  /**
   * Normalizes a menu item definition into the internal item format.
   * @param {object} [item={}] - Raw menu item definition
   * @returns {object} Normalized item object
   */
  _normalizeItem(it = {}) {
    if (it.separator) return { separator: true, id: it.id != null ? String(it.id) : null, condition: it.condition, hidden: !!it.hidden };
    const item = {
      id: it.id != null ? String(it.id) : null,
      label: it.label,
      callback: it.callback,
      submenu: Array.isArray(it.submenu) ? it.submenu.map(s => this._normalizeItem(s)) : it.submenu,
      condition: it.condition,
      enabledCondition: it.enabledCondition,
      disabled: !!it.disabled,
      hidden: !!it.hidden
    };
    return item;
  }

  /**
   * Resolves a section label, supporting string or function labels.
   * @param {object} section - Section object.
   * @returns {string} Localized label text.
   */
  _sectionLabel(section) {
    const l = typeof section.label === 'function' ? section.label() : section.label;
    return __(l);
  }

  /**
   * Checks whether a section should be visible.
   * @param {object} section - Section object.
   * @returns {boolean} True when section is not hidden and condition passes.
   */
  _isSectionVisible(section) {
    return !section.hidden && (!section.condition || section.condition());
  }

  /**
   * Draws the menu bar background and bottom border.
   */
  _drawBar() {
    this.bg.clear();
    this.bg.beginFill(0x1a1a1a, 0.95);
    this.bg.drawRect(0, 0, game.width, this.barHeight);
    this.bg.endFill();
    this.bg.lineStyle(1, 0x444444, 1);
    this.bg.moveTo(0, this.barHeight - 0.5);
    this.bg.lineTo(game.width, this.barHeight - 0.5);
  }

  /**
   * Lays out visible section labels and updates their hit areas.
   */
  _layoutSections() {
    while (this.labelsLayer.children.length) this.labelsLayer.children[0].destroy();
    this._sectionHitAreas = [];
    let x = 4;
    this.sections.forEach((section, i) => {
      if (!this._isSectionVisible(section)) { section.x = x; section.width = 0; section.text = null; return; }
      const text = new Text(x, 1, this._sectionLabel(section), { ...FONTS.default });
      this.labelsLayer.addChild(text);
      const w = Math.max(20, text.width + 6);
      section.text = text;
      section.x = x;
      section.width = w;
      this._sectionHitAreas.push({ index: i, x: x - 2, y: 0, w: w + 4, h: this.barHeight });
      x += w + 2;
    });
  }

  /**
   * Checks whether the pointer is over the bar or any open dropdown.
   * @returns {boolean} True when pointer is inside menu interactive area.
   */
  isPointerOver() {
    const p = game.input.activePointer;
    if (!p) return false;
    const px = p.x, py = p.y;
    if (this.visible && py >= this.y && py <= this.y + this.barHeight && px >= 0 && px <= game.width) return true;
    return this._isPointerInOpenMenus(px, py);
  }

  /**
   * Returns whether menu interaction should be considered active.
   * Used by editor to block chart input while menus are in use.
   * @returns {boolean} True when a dropdown is open or pointer is over menu UI.
   */
  isMenuActive() {
    return this.active || this.isPointerOver();
  }

  /**
   * Tests pointer coordinates against open dropdown bounds.
   * @param {number} px - Pointer x.
   * @param {number} py - Pointer y.
   * @returns {boolean} True if pointer is inside any open dropdown.
   */
  _isPointerInOpenMenus(px, py) {
    for (const m of this.openPath) {
      if (!m || !m.container || !m.container.visible) continue;
      const b = m.bounds;
      if (px >= b.x && px <= b.x + b.w && py >= b.y && py <= b.y + b.h) return true;
    }
    return false;
  }

  /**
   * Shows the menu bar with a slide/fade tween.
   * Also sets `game.activeMenuBar` to block keyboard navigation in other UI.
   */
  _show() {
    if (this._visibleState && this.alpha >= 1) { this.visible = true; this.y = 0; this.alpha = 1; game.activeMenuBar = this; return; }
    if (this.parent && this.parent.bringToTop) this.parent.bringToTop(this);
    else if (game.world && game.world.bringToTop) game.world.bringToTop(this);
    this._visibleState = true;
    this.visible = true;
    game.activeMenuBar = this;
    if (this._tween) this._tween.stop();
    this.y = -this.barHeight;
    this.alpha = 0;
    this._tween = game.add.tween(this).to({ y: 0, alpha: 1 }, 160, Phaser.Easing.Quadratic.Out, true);
  }

  /**
   * Hides the menu bar with a slide/fade tween.
   * @param {boolean} [force=false] - Hide even when auto-hide conditions would normally block it.
   */
  _hide(force) {
    if (!force && (!this.config.autoHide || this.active || this._isPointerInOpenMenus(game.input.activePointer.x, game.input.activePointer.y))) return;
    if (!this._visibleState && !this.visible) return;
    this._visibleState = false;
    this.closeAllMenus();
    game.activeMenuBar = null;
    if (this._tween) this._tween.stop();
    this._tween = game.add.tween(this).to({ y: -this.barHeight, alpha: 0 }, 160, Phaser.Easing.Quadratic.In, true);
    this._tween.onComplete.addOnce(() => {
      if (!this._visibleState) {
        this.visible = false;
        if (game.activeMenuBar === this) game.activeMenuBar = null;
      }
    });
  }

  /**
   * Closes all open dropdown menus and clears section highlight.
   */
  closeAllMenus() {
    this.active = false;
    this._pressedItem = null;
    this.openPath = [];
    while (this.menusLayer.children.length) this.menusLayer.children[0].destroy();
    this._clearSectionHighlights();
  }

  /**
   * Removes section highlight by redrawing base bar.
   */
  _clearSectionHighlights() {
    this._drawBar();
  }

  /**
   * Highlights a top-level section.
   * @param {number} index - Section index.
   */
  _highlightSection(index) {
    this._clearSectionHighlights();
    const s = this.sections[index];
    if (!s || !this._isSectionVisible(s)) return;
    this.bg.beginFill(0xffffff, 0.2);
    this.bg.drawRect(s.x - 2, 0, s.width + 4, this.barHeight);
    this.bg.endFill();
  }

  /**
   * Filters menu items by `condition`/`hidden`, skipping invalid/leading separators.
   * @param {Array<object>} items - Item definitions.
   * @returns {Array<object>} Visible items.
   */
  _getVisibleItems(items) {
    let previous, previousVisible;
    return (items || []).filter(it => {
      const conditionMet = !it.hidden && (!it.condition || it.condition());
      const validSeparator = it.separator ? previous && previousVisible && !previous.separator : true;
      
      previous = it;
      previousVisible = conditionMet && validSeparator;
      
      return previousVisible;      
    });
  }

  /**
   * Resolves a menu item label, supporting function labels.
   * @param {object} it - Menu item.
   * @returns {string} Localized label or empty string for separators.
   */
  _itemLabel(it) {
    if (it.separator) return '';
    const l = typeof it.label === 'function' ? it.label() : it.label;
    return __(l || '');
  }

  /**
   * Calculates dropdown dimensions and layout metadata.
   * @param {Array<object>} items - Menu item definitions.
   * @returns {{w:number,h:number,labelH:number,visible:Array<object>,hasSubmenu:boolean}} Layout data.
   */
  _calcMenuSize(items) {
    const padL = this.config.paddingLeft;
    const padR = this.config.paddingRight;
    const charW = this.config.charWidth;
    const visible = this._getVisibleItems(items);
    const hasSubmenu = visible.some(it => it.submenu && this._getVisibleItems(it.submenu).length);
    const arrowSpace = hasSubmenu ? 10 : 0;
    let maxLen = 0, labels = 0, seps = 0;
    let labelH = 8;
    visible.forEach(it => {
      if (it.separator) { seps++; return; }
      labels++;
      maxLen = Math.max(maxLen, this._itemLabel(it).length);
    });
    if (labels > 0) {
      const t = new Text(0, 0, 'Ag', { ...FONTS.default });
      labelH = Math.max(8, t.height);
      t.destroy();
    }
    const w = Math.max(40, padL + (maxLen * charW) + arrowSpace + padR + 8);
    const h = (labels * labelH) + (seps * 4) + 4;
    return { w, h, labelH, visible, hasSubmenu };
  }

  /**
   * Opens a dropdown menu at a level, closing deeper levels first.
   * @param {Array<object>} items - Menu items for this level.
   * @param {number} x - Menu x position.
   * @param {number} y - Preferred menu y position.
   * @param {number} level - Depth level in open path.
   * @param {object|null} parentItem - Parent item that opened this submenu.
   * @returns {object} Open menu descriptor.
   */
  _openMenu(items, x, y, level, parentItem) {
    while (this.openPath.length > level) {
      const m = this.openPath.pop();
      if (m && m.container) m.container.destroy();
    }
    const size = this._calcMenuSize(items);
    let menuY = y;
    const totalH = size.h;
    const step = size.labelH || 8;
    if (menuY + totalH > game.height) {
      while (menuY + totalH > game.height && menuY > 10) menuY -= step;
      if (menuY < 10) menuY = 10;
    }
    let menuX = x;
    if (menuX + size.w > game.width) menuX = Math.max(0, (this.openPath[level - 1] ? this.openPath[level - 1].bounds.x - size.w + 1 : game.width - size.w));

    const container = game.add.graphics(menuX, menuY);
    this.menusLayer.addChild(container);
    container.beginFill(0x222222, 0.97);
    container.drawRect(0, 0, size.w, totalH);
    container.endFill();
    container.lineStyle(1, 0x555555, 1);
    container.drawRect(0, 0, size.w, totalH);

    const highlight = game.add.graphics(0, 0);
    container.addChild(highlight);

    const menuObj = { container, highlight, bounds: { x: menuX, y: menuY, w: size.w, h: totalH }, itemRects: [], level, labelH: size.labelH, _parentItem: parentItem || null };
    this.openPath.push(menuObj);
    this.active = true;
    
    let iy = 2;
    size.visible.forEach((it) => {
      if (it.separator) {
        const sep = game.add.graphics(0, iy + 1);
        sep.lineStyle(1, 0x666666, 0.8);
        sep.moveTo(3, 0); sep.lineTo(size.w - 3, 0);
        container.addChild(sep);
        menuObj.itemRects.push({ item: it, y: iy, h: 4, separator: true });
        iy += 4;
        return;
      }
      const lbl = this._itemLabel(it);
      const disabled = !!(it.disabled || (it.enabledCondition && !it.enabledCondition()));
      const t = new Text(this.config.paddingLeft + 4, iy, lbl, { ...FONTS.default });
      if (disabled) t.alpha = 0.45;
      container.addChild(t);
      const ih = size.labelH;
      const hasSub = it.submenu && this._getVisibleItems(it.submenu).length;
      if (hasSub) {
        const arrow = new Text(size.w - this.config.paddingRight - 8, iy, '>', { ...FONTS.default });
        if (disabled) arrow.alpha = 0.45;
        container.addChild(arrow);
      }
      menuObj.itemRects.push({ item: it, y: iy, h: ih, separator: false, hasSub, disabled });
      iy += ih;
    });
    return menuObj;
  }

  /**
   * Opens the root dropdown for a top-level section.
   * @param {number} index - Section index.
   */
  _openSection(index) {
    if (!this.active && typeof this.config.onRefresh === 'function') this.config.onRefresh();
    const section = this.sections[index];
    if (!section || !this._isSectionVisible(section)) { this.closeAllMenus(); return; }
    this._highlightSection(index);
    const items = this._getVisibleItems(section.items);
    if (!items.length) { this.closeAllMenus(); return; }
    this._openMenu(section.items, section.x - 2, this.barHeight, 0, null);
  }

  /**
   * Per-frame update: handles auto show/hide, hover highlights, section clicks and menu interaction.
   */
  update() {
    const p = game.input.activePointer;
    const px = p ? p.x : -1;
    const py = p ? p.y : -1;
    const inTop = py >= 0 && py <= Math.max(2, this.barHeight / 2);
    const overMenu = this.isPointerOver();

    if (this.config.autoHide) {
      if (inTop || overMenu || this.active) {
        this._hideTimer = 0;
        this._showTimer += game.time.elapsed;
        if (!this._visibleState && (this._showTimer >= this.config.showDelay || this.active)) this._show();
      } else {
        this._showTimer = 0;
        if (this._visibleState) {
          this._hideTimer += game.time.elapsed;
          if (this._hideTimer >= this.config.hideTimeout) this._hide(false);
        }
      }
    } else if (!this._visibleState) {
      this._show();
    }

    if (!this.visible && !this._visibleState) return;
    
    const overBar = py >= this.y && py <= this.y + this.barHeight && px >= 0 && px <= game.width;
    let hoverSection = -1;
    if (overBar) {
      for (const s of this._sectionHitAreas) {
        if (px >= s.x && px <= s.x + s.w) { hoverSection = s.index; break; }
      }
    }

    if (hoverSection !== -1) {
      if (this.active) {
        this._openSection(hoverSection);
      } else {
        this._highlightSection(hoverSection);
      }
      if (p.isDown) {
        if (this._pressedSection !== hoverSection) this._pressedSection = hoverSection;
      } else if (this._pressedSection === hoverSection) {
        if (this.active) this.closeAllMenus(); else this._openSection(hoverSection);
        this._pressedSection = -1;
      }
    } else {
      if (!this.active) this._clearSectionHighlights();
      if (!p.isDown) this._pressedSection = -1;
    }

    if (this.active) this._updateOpenMenus(px, py, p);
    if (!p.isDown) this._pressedSection = -1;
  }

  /**
   * Updates hover/press/click behavior for open dropdown menus.
   * @param {number} px - Pointer x.
   * @param {number} py - Pointer y.
   * @param {Phaser.Pointer} p - Active pointer.
   */
  _updateOpenMenus(px, py, p) {
    if (!this.openPath.length) { this.active = false; return; }

    let hovered = null;
    for (let i = this.openPath.length - 1; i >= 0; i--) {
      const m = this.openPath[i];
      const b = m.bounds;
      if (px >= b.x && px <= b.x + b.w && py >= b.y && py <= b.y + b.h) {
        for (const r of m.itemRects) {
          if (r.separator) continue;
          const ry = b.y + r.y;
          if (py >= ry && py <= ry + r.h) { hovered = { level: i, rect: r, menu: m }; break; }
        }
        if (!hovered) hovered = { level: i, rect: null, menu: m };
        break;
      }
    }

    for (let i = 0; i < this.openPath.length; i++) {
      const m = this.openPath[i];
      m.highlight.clear();
      if (hovered && hovered.level === i && hovered.rect && !hovered.rect.disabled) {
        const r = hovered.rect;
        m.highlight.beginFill(0xffffff, 0.3);
        m.highlight.drawRect(2, r.y, m.bounds.w - 4, r.h);
        m.highlight.endFill();
      }
    }

    if (hovered && hovered.rect) {
      const { menu, rect } = hovered;
      const item = rect.item;
      const hasSub = rect.hasSub;
      if (hasSub) {
        const existing = this.openPath[menu.level + 1];
        if (!existing || existing._parentItem !== item) {
          this._openMenu(item.submenu, menu.bounds.x + menu.bounds.w - 1, menu.bounds.y + rect.y - 2, menu.level + 1, item);
        }
      } else {
        while (this.openPath.length > menu.level + 1) {
          const cm = this.openPath.pop();
          if (cm && cm.container) cm.container.destroy();
        }
      }

      if (!rect.disabled && !hasSub) {
        if (p.isDown) this._pressedItem = item;
        else if (this._pressedItem === item) {
          const cb = item.callback;
          this.closeAllMenus();
          if (this.config.autoHide) this._hide(true);
          this._pressedItem = null;
          if (typeof cb === 'function') cb();
          return;
        }
      } else if (!p.isDown) {
        this._pressedItem = null;
      }
    } else {
      if (p.isDown) {
        const overBar = py >= this.y && py <= this.y + this.barHeight;
        const inMenu = this._isPointerInOpenMenus(px, py);
        if (!overBar && !inMenu) this.closeAllMenus();
      }
      if (!p.isDown) this._pressedItem = null;
    }

    if (!p.isDown) this._pressedItem = null;
  }

  // ===== Mod API =====

  /**
   * Returns a section by its string ID.
   * @param {string|number} id - Section identifier
   * @returns {object|null} The matching section, or null
   */
  getSectionById(id) {
    const sid = String(id);
    return this.sections.find(s => s && s.id === sid) || null;
  }

  /**
   * Returns the index of a section by its ID.
   * @param {string|number} id - Section identifier
   * @returns {number} Section index, or -1 when not found
   */
  getSectionIndexById(id) {
    const sid = String(id);
    return this.sections.findIndex(s => s && s.id === sid);
  }

  /**
   * Inserts a new top-level section at an optional position.
   * @param {object} section - Section definition to add
   * @param {number|string|object|null} [position=null] - Numeric index, 'start'/'end', or {before}/{after} reference
   * @returns {object} The normalized section that was added
   */
  addSection(section, position = null) {
    const sec = this._normalizeSection(section);
    if (!sec.id) sec.id = `section_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const idx = this._resolveInsertIndex(this.sections, position, true);
    this.sections.splice(idx, 0, sec);
    this._layoutSections();
    return sec;
  }

  /**
   * Removes a top-level section by ID.
   * @param {string|number} id - Section identifier
   * @returns {boolean} True when a section was removed
   */
  removeSection(id) {
    const i = this.getSectionIndexById(id);
    if (i === -1) return false;
    this.sections.splice(i, 1);
    this.closeAllMenus();
    this._layoutSections();
    return true;
  }

  /**
   * Shows or hides a top-level section.
   * @param {string|number} id - Section identifier
   * @param {boolean} [hidden=true] - Whether the section should be hidden
   * @returns {boolean} True when the section was found
   */
  setSectionHidden(id, hidden = true) {
    const s = this.getSectionById(id);
    if (!s) return false;
    s.hidden = !!hidden;
    this.closeAllMenus();
    this._layoutSections();
    return true;
  }

  /**
   * Moves a top-level section to another position.
   * @param {string|number} id - Section identifier
   * @param {number|string|object} position - Numeric index, 'start'/'end', or {before}/{after} reference
   * @returns {boolean} True when the section was moved
   */
  moveSection(id, position) {
    const i = this.getSectionIndexById(id);
    if (i === -1) return false;
    const [sec] = this.sections.splice(i, 1);
    const to = this._resolveInsertIndex(this.sections, position, true);
    this.sections.splice(to, 0, sec);
    this.closeAllMenus();
    this._layoutSections();
    return true;
  }

  /**
   * Finds a section or menu item recursively by ID.
   * @param {string|number} id - Section or item identifier
   * @param {Array<object>|null} [items=null] - Optional item list to search instead of sections
   * @returns {object|null} Match data with item, parent, index, items, and section, or null
   */
  findItem(id, items = null) {
    const sid = String(id);
    const list = items || this.sections;
    for (let i = 0; i < list.length; i++) {
      const node = list[i];
      if (!node) continue;
      if (node.id === sid) return { item: node, parent: null, index: i, items: list, section: items ? null : node };
      const children = Array.isArray(node.items) ? node.items : (Array.isArray(node.submenu) ? node.submenu : null);
      if (children) {
        const found = this._findItemInList(sid, children, node);
        if (found) { if (!items) found.section = node; return found; }
      }
    }
    return null;
  }

  /**
   * Recursively searches a menu item list for an ID.
   * @param {string} sid - String item identifier
   * @param {Array<object>} list - Item list to search
   * @param {object|null} parent - Parent item of the list
   * @returns {object|null} Match data with item, parent, index, and items, or null
   */
  _findItemInList(sid, list, parent) {
    for (let i = 0; i < list.length; i++) {
      const it = list[i];
      if (!it) continue;
      if (it.id === sid) return { item: it, parent, index: i, items: list };
      if (Array.isArray(it.submenu)) {
        const found = this._findItemInList(sid, it.submenu, it);
        if (found) return found;
      }
    }
    return null;
  }

  /**
   * Adds an item to a top-level section.
   * @param {string|number} sectionId - Target section identifier
   * @param {object} item - Item definition to add
   * @param {number|string|object|null} [position=null] - Insertion position
   * @returns {object|null} The normalized item, or null when the section is missing
   */
  addItem(sectionId, item, position = null) {
    const sec = this.getSectionById(sectionId);
    if (!sec) return null;
    const norm = this._normalizeItem(item);
    if (!norm.separator && !norm.id) norm.id = `item_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const idx = this._resolveInsertIndex(sec.items, position, false);
    sec.items.splice(idx, 0, norm);
    this.closeAllMenus();
    this._layoutSections();
    return norm;
  }

  /**
   * Adds an item to an existing item's submenu.
   * @param {string|number} parentItemId - Parent item identifier
   * @param {object} item - Submenu item definition to add
   * @param {number|string|object|null} [position=null] - Insertion position
   * @returns {object|null} The normalized item, or null when the parent is missing
   */
  addSubmenuItem(parentItemId, item, position = null) {
    const found = this.findItem(parentItemId);
    if (!found || !found.item || found.item.separator) return null;
    if (!Array.isArray(found.item.submenu)) found.item.submenu = [];
    const norm = this._normalizeItem(item);
    if (!norm.separator && !norm.id) norm.id = `item_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const idx = this._resolveInsertIndex(found.item.submenu, position, false);
    found.item.submenu.splice(idx, 0, norm);
    this.closeAllMenus();
    return norm;
  }

  /**
   * Removes a section or item by ID.
   * @param {string|number} id - Section or item identifier
   * @returns {boolean} True when the entry was removed
   */
  removeItem(id) {
    const found = this.findItem(id);
    if (!found || !found.items) return false;
    found.items.splice(found.index, 1);
    this.closeAllMenus();
    this._layoutSections();
    return true;
  }

  /**
   * Shows or hides a menu item.
   * @param {string|number} id - Item identifier
   * @param {boolean} [hidden=true] - Whether the item should be hidden
   * @returns {boolean} True when the item was found
   */
  setItemHidden(id, hidden = true) {
    const found = this.findItem(id);
    if (!found || !found.item) return false;
    found.item.hidden = !!hidden;
    this.closeAllMenus();
    this._layoutSections();
    return true;
  }

  /**
   * Moves a menu item within its current list.
   * @param {string|number} id - Item identifier
   * @param {number|string|object} position - Insertion position
   * @returns {boolean} True when the item was moved
   */
  moveItem(id, position) {
    const found = this.findItem(id);
    if (!found || !found.items) return false;
    const [item] = found.items.splice(found.index, 1);
    const to = this._resolveInsertIndex(found.items, position, false, id);
    found.items.splice(Math.max(0, Math.min(to, found.items.length)), 0, item);
    this.closeAllMenus();
    this._layoutSections();
    return true;
  }

  /**
   * Resolves a flexible insertion position into an array index.
   * @param {Array<object>} list - Target list
   * @param {number|string|object|null} position - Numeric index, 'start'/'end', or {before}/{after} reference
   * @param {boolean} isSection - Whether the list contains sections
   * @param {string|null} [movingId=null] - ID of an item being moved, to avoid self-reference
   * @returns {number} Insertion index
   */
  _resolveInsertIndex(list, position, isSection, movingId = null) {
    if (position == null) return list.length;
    if (typeof position === 'number') return Math.max(0, Math.min(position, list.length));
    if (typeof position === 'string') {
      if (position === 'start') return 0;
      if (position === 'end') return list.length;
    }
    if (typeof position === 'object') {
      const refId = String(position.before || position.after || '');
      if (!refId) return list.length;
      let idx = list.findIndex(x => x && String(x.id) === refId);
      if (idx === -1) return list.length;
      if (movingId && String(list[idx].id) === String(movingId)) idx = list.findIndex(x => x && String(x.id) === refId);
      if (position.before) return idx;
      if (position.after) return idx + 1;
    }
    return list.length;
  }

  /**
   * Destroys menu visuals/tweens and clears global active menu bar reference.
   * @param {...any} args - Phaser destroy args.
   */
  destroy(...args) {
    this.closeAllMenus();
    if (this._tween) this._tween.stop();
    if (game.activeMenuBar === this) game.activeMenuBar = null;
    super.destroy(...args);
  }
}
