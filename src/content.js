function createButton(text, backgroundColor, top) {
  let button = document.createElement('button');
  button.style.position = 'fixed';
  button.style.top = top;
  button.style.right = '10px';
  button.style.zIndex = '9999';
  button.innerText = text;
  button.style.background = backgroundColor;
  button.style.color = 'white';
  button.style.border = 'none';
  button.style.borderRadius = '5px';
  button.style.padding = '10px 20px';
  button.style.cursor = 'pointer';
  return button;
}

// Create and append the Filter Wishlist button
const filterButton = createButton('Filter Wishlist', '#FF9900', '177px');
filterButton.onclick = () => runWishlistAction(filterItems);
document.body.appendChild(filterButton);

// Create and append the Sort by Discount button
const sortButton = createButton('Sort by Discount', '#FF9900', '225px');
sortButton.onclick = () => runWishlistAction(sortItemsByDiscount);
document.body.appendChild(sortButton);

const status = document.createElement('div');
Object.assign(status.style, {
  position: 'fixed',
  top: '273px',
  right: '10px',
  zIndex: sortButton.style.zIndex,
  maxWidth: 'min(220px, calc(100vw - 20px))',
  boxSizing: 'border-box',
  background: 'white',
  color: '#0f1111',
  borderRadius: '8px',
  fontSize: '0.875rem',
  lineHeight: '1.4',
});
const statusMessage = document.createElement('div');
statusMessage.setAttribute('role', 'status');
statusMessage.style.fontWeight = '700';
const statusDetail = document.createElement('div');
Object.assign(statusDetail.style, {
  color: '#454d4d',
  fontVariantNumeric: 'tabular-nums',
});
status.append(statusMessage, statusDetail);
document.body.appendChild(status);

const itemSelector = 'li.g-item-sortable';
const endSelector = '#endOfListMarker';
let loadingWishlist = false;
const itemCountFormat = new Intl.NumberFormat('en');

function setStatus(message) {
  status.style.padding = message ? '10px 12px' : '';
  status.style.border = message ? '1px solid #b9c1c1' : '';
  statusMessage.textContent = message;
  statusDetail.textContent = '';
}

async function runWishlistAction(action) {
  if (loadingWishlist) return;

  const itemsContainer = document.getElementById('g-items');
  if (!itemsContainer) return;

  setStatus('');
  if (itemsContainer.querySelector(endSelector)) {
    action(itemsContainer);
    return;
  }

  const { scrollX: left, scrollY: top } = window;
  const wishlistUrl = location.href;
  loadingWishlist = true;
  filterButton.setAttribute('aria-disabled', 'true');
  sortButton.setAttribute('aria-disabled', 'true');
  setStatus('Loading wishlist…');

  try {
    const complete = await loadWishlist(itemsContainer, wishlistUrl);
    setStatus('');
    if (!itemsContainer.isConnected || location.href !== wishlistUrl) return;

    if (complete) {
      action(itemsContainer);
    } else {
      setStatus('Couldn’t load the full wishlist. Try again.');
    }
  } finally {
    if (itemsContainer.isConnected && location.href === wishlistUrl) {
      window.scrollTo({ left, top, behavior: 'instant' });
    }
    loadingWishlist = false;
    filterButton.removeAttribute('aria-disabled');
    sortButton.removeAttribute('aria-disabled');
  }
}

async function loadWishlist(itemsContainer, wishlistUrl) {
  let itemCount = -1;
  let lastProgress = performance.now();

  while (itemsContainer.isConnected && location.href === wishlistUrl) {
    if (itemsContainer.querySelector(endSelector)) return true;

    const currentCount = itemsContainer.querySelectorAll(itemSelector).length;
    if (currentCount > itemCount) {
      itemCount = currentCount;
      lastProgress = performance.now();
      const label = itemCount === 1 ? 'item' : 'items';
      statusDetail.textContent = `${itemCountFormat.format(itemCount)} ${label} loaded`;
    }
    if (performance.now() - lastProgress >= 15000) return false;

    // Bring Amazon's loading area into view after each batch extends the list.
    const listBottom = itemsContainer.getBoundingClientRect().bottom + window.scrollY;
    window.scrollTo({ top: listBottom - window.innerHeight + 100, behavior: 'instant' });
    await waitForWishlistChange(itemsContainer);
  }

  return false;
}

function waitForWishlistChange(itemsContainer) {
  return new Promise(resolve => {
    const observer = new MutationObserver(finish);
    // Retry the scroll when Amazon updates the layout without adding rows.
    const timer = setTimeout(finish, 250);
    observer.observe(itemsContainer, { childList: true });

    function finish() {
      observer.disconnect();
      clearTimeout(timer);
      resolve();
    }
  });
}

function filterItems(itemsContainer) {
  const itemsToRemove = Array.from(itemsContainer.querySelectorAll(itemSelector)).filter(item => {
    if (item.querySelector('.wl-deal-rich-badge-label')) return false;
    if (!item.querySelector('.itemPriceDrop')) return true;

    const priceElement = item.querySelector('span.a-offscreen');
    const rawPrice = priceElement ? priceElement.innerText || priceElement.textContent : '';
    return parseFloat(rawPrice.replace(/[^\d.]/g, '')) > 999999;
  });
  itemsToRemove.forEach(item => item.remove());
}

function sortItemsByDiscount(itemsContainer) {
  const items = Array.from(itemsContainer.querySelectorAll(itemSelector), item => ({
    item,
    discount: extractDiscountPercentage(item),
  }));
  items.sort((a, b) => b.discount - a.discount);

  const endMarker = itemsContainer.querySelector(endSelector);
  const endRow = endMarker.closest('li') || endMarker;
  const sortAnchor = endRow.parentElement === itemsContainer ? endRow : null;
  const sortedItems = document.createDocumentFragment();
  items.forEach(({ item }) => sortedItems.appendChild(item));
  itemsContainer.insertBefore(sortedItems, sortAnchor);
}

function extractDiscountPercentage(item) {
  let discountPercentage = 0;

  // Attempt old selectors first
  let discountElement = item.querySelector('.itemPriceDrop span');
  if (discountElement) {
      const discountText = discountElement.innerText;
      let match = discountText.match(/(\d+)\s*%/);
      if (match && match[1]) discountPercentage = parseInt(match[1], 10);
  }

  // Attempt known deal badge selectors if no discount found
  if (discountPercentage === 0) {
      let badgeElement = item.querySelector('.wl-deal-rich-badge-label span:nth-child(2)');
      if (badgeElement) {
          const discountText = badgeElement.innerText;
          let match = discountText.match(/(\d+)%/);
          if (match && match[1]) discountPercentage = parseInt(match[1], 10);
      }
  }

  // If still no discount found, try a more generic approach:
  if (discountPercentage === 0) {
      // Look for any text node in the item that might indicate a discount
      let itemText = item.innerText || '';
      let matches = itemText.match(/(\d+)%\s*desc/i);
      if (matches && matches[1]) {
          discountPercentage = parseInt(matches[1], 10);
      }
  }

  return discountPercentage;
}
