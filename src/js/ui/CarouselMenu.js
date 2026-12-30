/**
 * @class CarouselMenu
 * @category UI Classes
 * @summary Vertical scrolling menu with animations and scrollbar
 * @constructor
 * @param {number} x - X position of the menu sprite
 * @param {number} y - Y position of the menu sprite
 * @param {number} width - Viewport width in pixels
 * @param {number} height - Viewport height in pixels
 * @param {object} [config={}] - Menu behavior and styling configuration
 * @features
 * Vertical scrolling list with page-based navigation
 * Gradient item backgrounds and alpha animations
 * Auto-hiding scroll bar with fade out
 * Signal-based select, confirm, and cancel events
 * @description
 * CarouselMenu is a scrollable vertical menu that animates item selection
 * with alpha and position tweens. Items can be added with text, icons, and
 * callbacks, and the menu supports gamepad, mouse wheel, and hover input.
 * Confirming plays a selection animation before dispatching onConfirm and
 * destroying the menu.
 * @example
 * // Modding usage example
 * const menu = new CarouselMenu(4, 4, 140, 96, { bgcolor: '#222222' });
 * menu.addItem('Easy', () => startSong(1));
 * menu.addItem('Medium', () => startSong(2));
 * menu.addItem('Hard', () => startSong(3));
 * menu.onConfirm.add(() => {});
 */
class CarouselMenu extends Phaser.Sprite {
  constructor(x, y, width, height, config = {}) {
    super(game, x, y);
    
    /** @type {object} Merged behavior and styling configuration */
    this.config = {
      animate: true,
      align: 'left',
      bgcolor: '#3498db',
      fgcolor: 0xffffff,
      disableNavigation: false,
      disableScrollBar: false,
      disableConfirm: false,
      disableCancel: false,
      disableMouse: false,
      inactiveAlpha: 0.4,
      hoverAlpha: 0.7,
      activeAlpha: 0.9,
      doubleClickConfirm: false,
      gradient: true,
      itemHeight: 8,
      itemSpacing: 1,
      id: null,
      remember: true,
      menuName: null,
      dispatchMenuIn: true,
      dispatchMenuOut: true,
      ...config,
      margin: { top: 4, bottom: 4, left: 4, right: 4, ...(config.margin || {}) },
    };
    
    /** @type {object} Menu viewport dimensions ({ width, height }) */
    this.viewport = {
      width: width,
      height: height
    };
    
    /** @type {Array} Menu items added to the carousel */
    this.items = [];
    /** @type {number} Index of the currently selected item */
    this.selectedIndex = 0;
    /** @type {?number} Remembered index waiting for its item to be added */
    this.pendingRememberedIndex = null;

    if (this.config.id && this.config.remember) {
      const remembered = CarouselMenu.rememberedSelections[this.config.id];
      if (Number.isInteger(remembered) && remembered > 0) {
        this.selectedIndex = remembered;
        this.pendingRememberedIndex = remembered;
      }
    }
    /** @type {number} Index of the mouse-hovered item */
    this.hoveredIndex = 0;
    /** @type {number} Index of the first visible item */
    this.scrollOffset = 0;
    /** @type {number} Height of a single item row in pixels */
    this.itemHeight = this.config.itemHeight;
    /** @type {number} Vertical spacing between item rows in pixels */
    this.itemSpacing = this.config.itemSpacing;
    /** @type {number} Combined pitch of one item row (height plus spacing) */
    this.totalItemHeight = this.itemHeight + this.itemSpacing;
    
    /** @type {number} Number of items that fit in the visible viewport */
    this.visibleItems = Math.floor((height - this.config.margin.top - this.config.margin.bottom) / this.totalItemHeight);
    this.visibleItems = Math.max(1, this.visibleItems);
    
    /** @type {boolean} Whether a scroll animation is currently in progress */
    this.isAnimating = false;
    /** @type {boolean} Whether menu input is accepted */
    this.inputEnabled = true;
        
    // Scroll bar
    if (!this.config.disableScrollBar) {
      /** @type {Phaser.Graphics} Auto-hiding scroll bar indicator */
      this.scrollBar = game.add.graphics(this.viewport.width - 3, this.config.margin.top);
      this.scrollBar.alpha = 0; // Start hidden
      this.addChild(this.scrollBar);
      
      /** @type {?Phaser.Tween} Tween animating the scroll bar fade */
      this.scrollBarTween = null;
    }
    
    // Track input state
    /** @type {?number} Timestamp of the first press used for press-and-hold scrolling */
    this.firstPressTime = undefined;
    /** @type {number} Timestamp of the last processed press */
    this.lastPress = 0;
    /** @type {number} Timestamp of the last update tick */
    this.lastUpdate = 0;
    /** @type {?string} Optional menu id for onMenuIn/onMenuOut dispatch */
    this.menuName = this.config.menuName || null;
    /** @type {boolean} Guards duplicate onMenuOut dispatch */
    this._menuOutDispatched = false;
    
    this.setupInput();
    
    if (!this.config.silent) {
      window.mainCarousel = this;
      game.add.existing(this);
    }
    if (this.menuName && this.config.dispatchMenuIn && game.onMenuIn) {
      game.onMenuIn.dispatch(this.menuName, this);
    }
  }
  
  /**
   * Creates the navigation signals and subscribes to the mouse wheel.
   */
  setupInput() {
    gamepad.releaseAll();

    /** @type {Phaser.Signal} Dispatched with the index when selection moves */
    this.onSelect = new Phaser.Signal();
    /** @type {Phaser.Signal} Dispatched when a menu item is confirmed */
    this.onConfirm = new Phaser.Signal();
    /** @type {Phaser.Signal} Dispatched when the menu is cancelled */
    this.onCancel = new Phaser.Signal();
    
    mouse.onWheel.add(direction => {
      this.scroll(direction == 'up' ? -1 : 1);
    });
  }
  
  /**
   * Adds a selectable menu item with an optional icon and callback.
   * @param {string} text - Item label, localized unless already localized
   * @param {Function} [callback] - Called with the item when confirmed
   * @param {object} [data={}] - Custom data: icon, height, and bgcolor
   * @returns {object} The created item object
   */
  addItem(text, callback = null, data = {}) {
    const index = this.items.length;
    
    const item = {
      parent: null,
      background: null,
      text: null,
      textContent: text._localized ? text : __(text),
      callback: callback,
      data: data,
      index: index,
      originalX: this.config.align === 'right' ? this.config.margin.right : this.config.margin.left,
      originalAlpha: this.config.inactiveAlpha,
      isSelected: false,
      isHovered: false,
      alphaTween: null
    };
    
    this.items.push(item);

    if (this.pendingRememberedIndex === index) {
      this.pendingRememberedIndex = null;
    }
    
    this.updateSelection();
    
    return item;
  }
  
  /**
   * Builds the sprites for an item: background, icon, and text.
   * Also wires up its mouse over, out, and click handlers.
   * @param {object} item - The item to create visuals for
   * @param {boolean} isSelected - Whether the item starts selected
   */
  createItemVisuals(item, isSelected) {
    const index = item.index;
    let xPos = this.config.margin.left;
    let yPos = item.initialY || this.config.margin.top + (index * this.totalItemHeight);
    const data = item.data;
    
    item.initialY = null;
    
    const itemParent = new Phaser.Sprite(game, xPos, yPos);
    itemParent.alpha = this.config.inactiveAlpha;
    this.addChild(itemParent);
    
    const bgWidth = this.viewport.width - this.config.margin.left - this.config.margin.right;
    const bgHeight = data.height || this.itemHeight;
    
    const background = this.createGradientBackground(bgWidth, bgHeight, data.bgcolor);
    background.x = item.originalX;
    itemParent.addChild(background);
    
    const textX = this.config.align === 'right' ? 
      bgWidth - 8 : 8;
    const textAnchor = this.config.align === 'right' ? 1 : 0;
    
    const itemIcon = item.data.icon ? game.add.sprite(textX, 0, 'ui_icons', item.data.icon - 1) : null;
    if (itemIcon) itemParent.addChild(itemIcon);
    
    const itemText = new Text(itemIcon ? textX * 2 : textX, 0, item.textContent, {
      ...FONTS.small
    });
    itemText.anchor.x = textAnchor;
    itemText.y = 1;
    itemParent.addChild(itemText);
    
    if (item.textContent.length * 4 > this.viewport.width -16) {
      itemText.write(item.textContent.substr(0, Math.floor(this.viewport.width - 16) / 4));
    }
    
    item.parent = itemParent;
    item.background = background;
    item.text = itemText;
    
    item.parent.inputEnabled = !this.config.disableMouse;
    item.parent.events.onInputDown.add(() => {
      if (this.config.disableNavigation) return;
      if (this.doubleClickConfirm) {
        if (!this.selectedIndex != item.index) {
          this.selectIndex(item.index);
        } else {
          this.confirm();
        }
      } else {
        this.selectIndex(item.index);
        this.confirm();
      }
    });
    item.parent.events.onInputOver.add(() => this.hoverItem(item));
    item.parent.events.onInputOut.add(() => this.houtItem(item));
  }
  
  /**
   * Destroys an item's parent sprite and clears its visual references.
   * @param {object} item - The item whose visuals to remove
   */
  removeItemVisuals(item) {
    item.parent?.destroy();
    item.parent = null;
    item.background = null;
    item.text = null;
  }
  
  /**
   * Creates a horizontal gradient (or solid) background sprite for menu items.
   * @param {number} width - Background width.
   * @param {number} height - Background height.
   * @param {string} [color] - Optional item color override.
   * @returns {Phaser.Sprite} Background sprite.
   */
  createGradientBackground(width, height, color) {
    const bitmap = game.add.bitmapData(width, height);
    
    const gradient = bitmap.context.createLinearGradient(
      this.config.align === 'right' ? width : 0, 0,
      this.config.align === 'right' ? 0 : width, 0
    );
    
    const bgcolor = color || this.config.bgcolor;
    
    if (this.config.align === 'right') {
      gradient.addColorStop(0, 'transparent');
      gradient.addColorStop(0.3, bgcolor);
      gradient.addColorStop(1, bgcolor);
    } else {
      gradient.addColorStop(0, bgcolor);
      gradient.addColorStop(0.7, bgcolor);
      gradient.addColorStop(1, 'transparent');
    }
    
    bitmap.context.fillStyle = this.config.gradient ? gradient : bgcolor;
    
    bitmap.context.fillRect(0, 0, width, height);
    
    const sprite = game.add.sprite(0, 0, bitmap);
    return sprite;
  }
  
  /**
   * Runs the per-frame input and animation update.
   */
  update() {
    if (this.pendingRememberedIndex !== null && this.items.length > 0 && this.pendingRememberedIndex >= this.items.length) {
      this.pendingRememberedIndex = null;
      this.selectedIndex = 0;
      this.updateSelection();
    }

    if (!this.inputEnabled || game.time.now == this.lastUpdate) return;
    
    this.lastUpdate = game.time.now;
    
    this.handleInput();
    this.updateAnimations();
  }
  
  /**
   * Reads gamepad input and navigates, confirms, or cancels accordingly.
   * Uses a dynamic cooldown so held directions repeat at increasing speed.
   */
  handleInput() {
    if (this.config.disableNavigation || game.activeMenuBar) return;
    
    const timeSinceLastPress = game.time.now - this.lastPress;
    const timeSinceFirstPress = game.time.now - (this.firstPressTime || 0);
    
    // Dynamic cooldown logic
    let cooldown = 100;
  
    if (timeSinceFirstPress < 1000) {
      cooldown = 1000;
    } else if (timeSinceFirstPress < 2000) {
      cooldown = 500;
    } else if (timeSinceFirstPress < 2500) {
      cooldown = 200;
    } else {
      cooldown = 100;
    }
  
    // Handle pressed buttons
    if (gamepad.pressed.up) {
      this.navigate(-1);
      this.resetPressTiming();
      return;
    } else if (gamepad.pressed.down) {
      this.navigate(1);
      this.resetPressTiming();
      return;
    } else if (gamepad.pressed.left) {
      this.navigate(-1, true);
      this.resetPressTiming();
      return;
    } else if (gamepad.pressed.right) {
      this.navigate(1, true);
      this.resetPressTiming();
      return;
    }
    
    if (gamepad.pressed.a) {
      this.confirm();
      this.resetPressTiming();
      return;
    }
    
    if (gamepad.pressed.b) {
      this.cancel();
      this.resetPressTiming();
      return;
    }
      
    const cooldownEnded = timeSinceLastPress >= cooldown;
    
    if (cooldownEnded) {
      // Handle held buttons
      if (gamepad.held.up) {
        this.navigate(-1);
        this.updatePressTiming();
      } else if (gamepad.held.down) {
        this.navigate(1);
        this.updatePressTiming();
      } else if (gamepad.held.left) {
        this.navigate(-1, true);
        this.updatePressTiming();
      } else if (gamepad.held.right) {
        this.navigate(1, true);
        this.updatePressTiming();
      }
    }
  }
  
  /**
   * Moves the selection by the given direction, wrapping or paging.
   * @param {number} direction - +1 for down, -1 for up
   * @param {boolean} [page] - When true, jump by a full page instead
   */
  navigate(direction, page) {
    if (this.items.length === 0 || this.isAnimating) return;
    
    let scrollAmount = page ? direction * Math.max(1, this.visibleItems) : direction;
    
    let newIndex = this.selectedIndex + scrollAmount;
    
    if (!page) {
      if (newIndex < 0) newIndex = this.items.length - 1;
      if (newIndex > this.items.length - 1) newIndex = 0;
    } else {
      if (newIndex < 0) newIndex = 0;
      if (newIndex > this.items.length - 1) newIndex = this.items.length - 1;
    }
    
    if (newIndex !== this.selectedIndex) {
      this.selectedIndex = newIndex;
      this.updateSelection();
      this.playNavSound();
      this.onSelect.dispatch(this.selectedIndex, this.items[this.selectedIndex]);
      
      // Show scroll bar when navigating
      if (!this.config.disableScrollBar) {
        this.showScrollBar();
      }
    }
  }
  
  /**
   * Scrolls the viewport offset and hovered index by the given delta.
   * @param {number} [delta=0] - Amount to scroll by
   */
  scroll(delta = 0) {
    this.scrollOffset += delta;
    this.hoveredIndex += delta;
    
    this.scrollOffset = Phaser.Math.clamp(
      this.scrollOffset,
      0,
      Math.max(0, this.items.length - this.visibleItems)
    );
    this.hoveredIndex = Phaser.Math.clamp(
      this.hoveredIndex,
      0,
      this.items.length - 1
    );
    
    const target = this.items[this.hoveredIndex];
    
    if (target) {
      this.updateItemVisibility(this.hoveredIndex);
      this.updateItemPositions();
    }
  }
  
  /**
   * Selects the item at the given index and dispatches the onSelect signal.
   * @param {number} index - Item index to select
   */
  selectIndex(index) {
    this.selectedIndex = index;
    this.updateSelection();
    this.onSelect.dispatch(index, this.items[index]);
  }
  
  /**
   * Recomputes scroll offset, visibility, item positions, and the scroll bar.
   */
  updateSelection() {
    this.adjustScroll();
    
    this.updateItemVisibility();    
    this.updateItemPositions();
    
    // Update scroll bar after selection changes
    if (!this.config.disableScrollBar) {
      this.updateScrollBar();
    }

    if (this.pendingRememberedIndex === null) {
      this.saveRememberedSelection();
    }
  }

  /**
   * Stores the current selection for this menu's configured id, when remembering is enabled.
   */
  saveRememberedSelection() {
    if (!this.config.id || !this.config.remember) return;
    CarouselMenu.rememberedSelections[this.config.id] = this.selectedIndex;
  }
  
/**
   * Marks an item selected and starts its alpha pulse animation.
   * @param {object} item - The item to select
   */
  selectItem(item) {
    // Deselect previously selected item
    const previouslySelected = this.items.find(i => i.isSelected && i !== item);
    if (previouslySelected) {
      this.deselectItem(previouslySelected);
    }
    
    item.isSelected = true;
    
    // Stop any existing tween
    if (item.alphaTween) {
      item.alphaTween.stop();
    }
    
    if (item.parent) {
      if (this.config.animate) {
        // Start yoyo animation for selected item
        item.alphaTween = game.add.tween(item.parent)
          .to({ alpha: this.config.activeAlpha }, 250, Phaser.Easing.Quadratic.InOut, true, 0, -1, true)
          .yoyo(true, 500);
      } else {
        item.parent.alpha = this.config.activeAlpha;
      }
      if (item.text && item.textContent.length * 4 > this.viewport.width -16) {
        item.text.scrollwrite(item.textContent, Math.floor(this.viewport.width - 16) / 4);
      }
    }
  }
  
  /**
   * Marks an item deselected and tweens it back to its inactive alpha.
   * @param {object} item - The item to deselect
   */
  deselectItem(item) {
    item.isSelected = false;
    
    // Stop yoyo animation
    if (item.alphaTween) {
      item.alphaTween.stop();
      item.alphaTween = null;
    }
    
    // Update visual for unselected items 
    if (item.parent) {
      if (this.config.animate) {
        game.add.tween(item.parent)
          .to({ alpha: this.config.inactiveAlpha }, 100, Phaser.Easing.Quadratic.Out, true);
      } else {
        item.parent.alpha = this.config.inactiveAlpha;
      }
      if (item.text && item.text.isScrolling()) {
        item.text.stopScrolling();
        item.text.write(item.textContent.substr(0, Math.floor(this.viewport.width - 16) / 4));
      }
    }
  }
  
  /**
   * Marks an item hovered and tweens it to the hover alpha.
   * @param {object} item - The item being hovered
   */
  hoverItem(item) {
    if (this.config.disableNavigation) return;
    
    // Hout previously hovered item
    const previouslyHovered = this.items.find(i => i.isHovered && i !== item);
    if (previouslyHovered) {
      this.houtItem(previouslyHovered);
    }
    
    if (item.isSelected || item.isHovered) return;
    
    this.hoveredIndex = item.index;
    
    item.isHovered = true;
    
    // Stop any existing tween
    if (item.alphaTween) {
      item.alphaTween.stop();
    }
    
    if (item.parent) {
      if (this.config.animate) {
        // Start yoyo animation for selected item
        item.alphaTween = game.add.tween(item.parent)
          .to({ alpha: this.config.hoverAlpha }, 250, Phaser.Easing.Quadratic.InOut, true);
      } else {
        item.parent.alpha = this.config.hoverAlpha;
      }
      if (item.text && item.textContent.length * 4 > this.viewport.width -16) {
        //item.text.scrollwrite(item.textContent, Math.floor(this.viewport.width - 16) / 4);
      }
    }
  }
  
  /**
   * Clears the hover state and tweens an item back to its inactive alpha.
   * @param {object} item - The item no longer being hovered
   */
  houtItem(item) {
    if (this.config.disableNavigation) return;
    if (item.isSelected || !item.isHovered) return;

    item.isHovered = false;
    
    // Stop any animation
    if (item.alphaTween) {
      item.alphaTween.stop();
      item.alphaTween = null;
    }
    
    // Update visual
    if (item.parent) {
      if (this.config.animate) {
        game.add.tween(item.parent)
          .to({ alpha: this.config.inactiveAlpha }, 100, Phaser.Easing.Quadratic.Out, true);
      } else {
        item.parent.alpha = this.config.inactiveAlpha;
      }
      if (item.text && item.text.isScrolling()) {
        //item.text.stopScrolling();
        //item.text.write(item.textContent.substr(0, Math.floor(this.viewport.width - 16) / 4));
      }
    }
  }
  
  /**
   * Clamps the scroll offset so the selected item stays visible.
   */
  adjustScroll() {
    if (this.selectedIndex < this.scrollOffset) {
      this.scrollOffset = this.selectedIndex;
    } else if (this.selectedIndex >= this.scrollOffset + this.visibleItems) {
      this.scrollOffset = this.selectedIndex - this.visibleItems + 1;
    }
    
    this.scrollOffset = Phaser.Math.clamp(
      this.scrollOffset,
      0,
      Math.max(0, this.items.length - this.visibleItems)
    );
  }
  
  /**
   * Redraws and reveals the scroll bar when items overflow the viewport.
   */
  updateScrollBar() {
    if (this.config.disableScrollBar) return;
    
    // Clear previous scroll bar
    this.scrollBar.clear();
    
    // Only show scroll bar if there are more items than visible
    if (this.items.length <= this.visibleItems) {
      this.hideScrollBar();
      return;
    }
    
    const contentHeight = this.viewport.height - this.config.margin.top - this.config.margin.bottom;
    const totalItems = this.items.length;
    
    // Calculate scroll bar dimensions
    const scrollBarHeight = Math.max(8, (this.visibleItems / totalItems) * contentHeight);
    const scrollBarWidth = 1;
    
    // Calculate scroll bar position
    const scrollRange = totalItems - this.visibleItems;
    const scrollProgress = this.scrollOffset / scrollRange;
    const scrollBarY = scrollProgress * (contentHeight - scrollBarHeight);
    
    // Draw scroll bar using fgcolor
    const fgcolor = Phaser.Color.hexToRGB(this.config.fgcolor);
    this.scrollBar.beginFill(fgcolor, 0.8);
    this.scrollBar.drawRect(0, scrollBarY, scrollBarWidth, scrollBarHeight);
    this.scrollBar.endFill();
    
    // Show scroll bar with fade in
    this.showScrollBar();
  }

  /**
   * Fades the scroll bar in and schedules an automatic fade out.
   */
  showScrollBar() {
    if (this.config.disableScrollBar) return;
    
    // Cancel any existing fade out tween
    if (this.scrollBarTween) {
      this.scrollBarTween.stop();
    }
    
    // Fade in immediately
    this.scrollBar.alpha = 1;
    
    // Start fade out after 1 second
    this.scrollBarTween = game.add.tween(this.scrollBar);
    
    this.scrollBarTween.to({ alpha: 0 }, 1000, Phaser.Easing.Quadratic.Out, true, 500)
      .onComplete.add(() => {
        this.scrollBarTween = null;
      });
  }

  /**
   * Immediately hides and clears the scroll bar.
   */
  hideScrollBar() {
    if (this.config.disableScrollBar) return;
    
    // Cancel any existing tween
    if (this.scrollBarTween) {
      this.scrollBarTween.stop();
      this.scrollBarTween = null;
    }
    
    // Hide immediately
    this.scrollBar.alpha = 0;
    this.scrollBar.clear();
  }
  
  /**
   * Creates or removes item visuals based on the current viewport visibility.
   * @param {number} [targetIndex] - Index to treat as selected
   */
  updateItemVisibility(targetIndex) {
    this.items.forEach((item, index) => {
      // TODO: Correcly place items based on their individual item.data.height and the space they take in viewport 
      const isSelected = index === (targetIndex || this.selectedIndex);
      const isVisible = index >= this.scrollOffset && 
                       index < this.scrollOffset + this.visibleItems;
      
      if (isVisible) {
        if (!item.parent) {
          this.createItemVisuals(item, isSelected);
        }
        if (isSelected && !item.isSelected) {
          this.selectItem(item);
        } else if (!isSelected && item.isSelected) {
          this.deselectItem(item);
        }
      } else {
        if (item.parent) {
          this.removeItemVisuals(item);
        }
        if (item.isSelected) {
          this.deselectItem(item);
        }
      }
    });
  }
  
  /**
   * Tweens or sets each visible item to its target viewport position.
   */
  updateItemPositions() {
    this.items.forEach((item, index) => {
      // TODO: Correcly place items based on their individual item.data.height and the space they take in viewport 
      
      const visibleIndex = index - this.scrollOffset;
      const targetY = this.config.margin.top + (visibleIndex * this.totalItemHeight);
      
      if (item.parent) {
        if (this.config.animate && !this.isAnimating) {
          game.add.tween(item.parent).to({ y: targetY }, 150, "Quad.easeOut", true);
        } else {
          item.parent.y = targetY;
        }
      } else {
        item.initialY = targetY;
      }
    });
  }
  
  /**
   * Placeholder for per-frame custom animation updates.
   */
  updateAnimations() {
    // Update any ongoing animations here, might be removed 
  }
  
  /**
   * Records press timing used for hold/repeat navigation acceleration.
   */
  updatePressTiming() {
    if (this.firstPressTime === undefined) {
      this.firstPressTime = game.time.now;
    }
    this.lastPress = game.time.now;
  }
  
  /**
   * Resets press timing after a discrete navigation action.
   */
  resetPressTiming() {
    this.firstPressTime = game.time.now;
    this.lastPress = game.time.now;
  }
  
  /**
   * Confirms the selected item after its selection animation completes.
   * Dispatches onConfirm, runs the item callback, then destroys the menu.
   */
  confirm() {
    if (this.items.length === 0 || this.isAnimating || this.config.disableConfirm) return;
    
    const selectedItem = this.items[this.selectedIndex];
    this.inputEnabled = false;
    this.isAnimating = true;
    
    this.animateSelection(selectedItem, () => {
      this.onConfirm.dispatch(this.selectedIndex, selectedItem);
      selectedItem.callback?.(selectedItem);
      this.destroy();
    });
  }
  
  /**
   * Plays the confirm animation: the chosen item glows while others fade out.
   * @param {object} item - The item being confirmed
   * @param {Function} callback - Called after the animation completes
   */
  animateSelection(item, callback) {
    this.isAnimating = true;
    
    // Stop all alpha tweens before starting selection animation
    this.items.forEach(otherItem => {
      if (otherItem.alphaTween) {
        otherItem.alphaTween.stop();
        otherItem.alphaTween = null;
      }
    });
    
    if (!item.parent) return;
    
    const fadeDirection = this.config.align === 'right' ? 100 : -100;
    
    this.items.forEach(otherItem => {
      if (otherItem !== item && otherItem.parent && otherItem.parent.visible) {
        game.add.tween(otherItem.parent).to({ 
          x: otherItem.parent.x + fadeDirection,
          alpha: 0 
        }, 500, "Quad.easeOut", true);
      }
    });
    
    // Ensure selected item is fully visible during selection
    if (item.alphaTween) {
      item.alphaTween.stop();
    }
    item.parent.alpha = 1;
    
    // Glow
    const bgWidth = this.viewport.width - this.config.margin.left - this.config.margin.right;
    const bgHeight = this.itemHeight;
    
    const background = this.createGradientBackground(bgWidth, bgHeight);
    background.x = this.config.align === 'right' ? this.config.margin.right : this.config.margin.left;
    background.alpha = 0;
    item.parent.addChild(background);
    
    const glowTween = game.add.tween(background).to({ alpha: 1 }, 100, "Linear", true);
    
    glowTween.onComplete.addOnce(() => {
      item.text.visible = false;
      const fadeOutTween = game.add.tween(item.parent).to({ alpha: 0 }, 100, "Linear", true);
      fadeOutTween.onComplete.addOnce(() => {
        this.isAnimating = false;
        callback?.();
      });
    });
    
    ENABLE_UI_SFX && Audio.play('ui_select');
  }
  
  /**
   * Plays the cancel animation, sliding items out before the callback runs.
   * @param {Function} callback - Called after the animation completes
   */
  animateCancel(callback) {
    this.isAnimating = true;
    
    // Stop all alpha tweens before starting selection animation
    this.items.forEach(item => {
      if (item.alphaTween) {
        item.alphaTween.stop();
        item.alphaTween = null;
      }
    });
    
    const fadeDirection = this.config.align === 'right' ? 100 : -100;
    
    this.items.forEach(item => {
      if (item.parent && item.parent.visible) {
        game.add.tween(item.parent).to({ 
          x: item.parent.x + fadeDirection,
          alpha: 0 
        }, 500, "Quad.easeOut", true);
      }
    });
    
    game.time.events.add(500, () => {
      callback?.();
      this.isAnimating = false;
    });
  }
  
  /**
   * Cancels the menu, playing the cancel animation before dispatching onCancel.
   */
  cancel() {
    if (!this.isAnimating && this.onCancel.getNumListeners() > 0 || this.config.disableCancel) {
      ENABLE_UI_SFX && Audio.play('ui_cancel');
      this.animateCancel(() => {
        this.onCancel.dispatch();
        this.destroy();
      });
    }
  }
  
  /**
   * Plays the UI navigation sound when enabled.
   */
  playNavSound() {
    ENABLE_UI_SFX && Audio.play('ui_nav');
  }
  
  /**
   * Clears all items, tweens, scroll bar, and signals.
   */
  clear() {
    // Stop all tweens before clearing
    this.items.forEach(item => {
      this.removeItemVisuals(item);
      if (item.alphaTween) {
        item.alphaTween.stop();
      }
      if (item.parent) {
        item.parent.destroy();
      }
    });
    this.items = [];
    this.selectedIndex = 0;
    this.pendingRememberedIndex = null;
    this.scrollOffset = 0;
    
    // Clean up scroll bar tween
    if (!this.config.disableScrollBar && this.scrollBarTween) {
      this.scrollBarTween.stop();
      this.scrollBarTween = null;
    }

    // Destroy the signals
    this.onSelect.dispose();
    this.onConfirm.dispose();
    this.onCancel.dispose();
  }
  
  /**
   * Destroys this menu and returns a fresh one with the same layout and config.
   * @returns {CarouselMenu} The replacement menu
   */
  replace() {
    this.destroy();
    return new CarouselMenu(this.x, this.y, this.viewport.width, this.viewport.height, this.config);
  }
  
  /**
   * Clears the menu state and destroys the sprite.
   */
  destroy() {
    if (!this._menuOutDispatched && this.menuName && game.onMenuOut) {
      this._menuOutDispatched = true;
      try { game.onMenuOut.dispatch(this.menuName, this); } catch (e) {}
    }
    this.disposed = true;
    this.clear();
    super.destroy();
  }
}

/**
 * In-memory selected index storage keyed by CarouselMenu config id.
 * @type {Object<string, number>}
 */
CarouselMenu.rememberedSelections = {};
