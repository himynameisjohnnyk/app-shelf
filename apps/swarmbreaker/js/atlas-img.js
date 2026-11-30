// atlas-img.js: puts the sprite atlas into the page as an <img> while the page is still loading, so the
// window's load event waits for it to decode and the game can start in one go.
'use strict';
document.write('<img id="atlas-img" alt="" hidden src="' + ATLAS_SRC + '">');
