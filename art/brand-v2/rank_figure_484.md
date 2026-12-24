# Rank figure (#484): numbers for the builder

Design: FigCraft, `art/brand-v2/rank_figure_484.py` (the same formulas). Units: screen px of the frame, origin top left. Box: x, y, width, height of the whole picture (it may leave the screen; it lies under every button, plate and panel).

## 1. Steps (units destroyed since the rank began)

| rank | from RP | look 2 | look 3 | look 4 |
|---|---|---|---|---|
| rookie | 0 | 1 | 3 | 5 |
| gunner | 40 | 2 | 4 | 7 |
| corporal | 100 | 5 | 14 | 25 |
| sergeant | 350 | 5 | 14 | 25 |
| demolisher | 600 | 6 | 18 | 32 |
| marine | 900 | 20 | 60 | 120 |


Commander and higher: no steps, today's figure, no line. A promotion battle counts for the old rank; the new rank starts at 0.

## 2. Pictures

`cx`: face middle, `eyes`: the line the placing hangs on (px of the source picture). Patch: centre x / width, centre y / height, radius / width. Emblem: the player's sticker trimmed to its alpha box, larger side = 1.62 x patch radius, centred on the patch. Look 1: no patch, no emblem, no fire. In versus the opponent's picture is mirrored (the emblem is not).

| rank | look | file | w | h | cx | eyes | patch x | patch y | patch r |
|---|---|---|---|---|---|---|---|---|---|
| rookie | 1 | `art/brand-v2/img/ranks-final-rookie-3.png` (cropped to alpha) | 615 | 1287 | 352 | 100 | - | - | - |
| rookie | 2 | `art/ranks-grow-484/img/final/rookie-2.png` | 799 | 1482 | 482 | 112 | 0.648 | 0.377 | 0.063 |
| rookie | 3 | `art/ranks-grow-484/img/final/rookie-3.png` | 1130 | 1435 | 621 | 152 | 0.538 | 0.415 | 0.048 |
| rookie | 4 | `art/ranks-grow-484/img/final/rookie-4.png` | 1303 | 1450 | 645 | 137 | 0.536 | 0.443 | 0.059 |
| gunner | 1 | `art/brand-v2/img/ranks-final-gunner.png` (cropped to alpha) | 688 | 1297 | 360 | 96 | - | - | - |
| gunner | 2 | `art/ranks-grow-484/img/final/gunner-2.png` | 1182 | 1491 | 599 | 146 | 0.570 | 0.419 | 0.052 |
| gunner | 3 | `art/ranks-grow-484/img/final/gunner-3.png` | 1273 | 1487 | 628 | 148 | 0.570 | 0.452 | 0.043 |
| gunner | 4 | `art/ranks-grow-484/img/final/gunner-4.png` | 1283 | 1486 | 678 | 118 | 0.488 | 0.410 | 0.065 |
| corporal | 1 | `art/brand-v2/img/ranks-final-corporal.png` (cropped to alpha) | 719 | 1301 | 414 | 105 | - | - | - |
| corporal | 2 | `art/ranks-grow-484/img/final/corporal-2.png` | 840 | 1483 | 494 | 123 | 0.619 | 0.386 | 0.067 |
| corporal | 3 | `art/ranks-grow-484/img/final/corporal-3.png` | 1013 | 1445 | 454 | 152 | 0.480 | 0.401 | 0.050 |
| corporal | 4 | `art/ranks-grow-484/img/final/corporal-4.png` | 1140 | 1444 | 579 | 161 | 0.505 | 0.407 | 0.048 |
| sergeant | 1 | `art/brand-v2/img/ranks-final-sergeant.png` (cropped to alpha) | 714 | 1296 | 375 | 94 | - | - | - |
| sergeant | 2 | `art/ranks-grow-484/img/final/sergeant-2.png` | 1089 | 1483 | 563 | 130 | 0.676 | 0.411 | 0.062 |
| sergeant | 3 | `art/ranks-grow-484/img/final/sergeant-3.png` | 1040 | 1429 | 536 | 127 | 0.681 | 0.410 | 0.060 |
| sergeant | 4 | `art/ranks-grow-484/img/final/sergeant-4.png` | 1331 | 1493 | 702 | 159 | 0.562 | 0.458 | 0.059 |
| demolisher | 1 | `art/brand-v2/img/ranks-final-demolisher.png` (cropped to alpha) | 722 | 1291 | 380 | 92 | - | - | - |
| demolisher | 2 | `art/ranks-grow-484/img/final/demolisher-2.png` | 836 | 1483 | 405 | 100 | 0.696 | 0.342 | 0.068 |
| demolisher | 3 | `art/ranks-grow-484/img/final/demolisher-3.png` | 1093 | 1449 | 591 | 100 | 0.428 | 0.375 | 0.070 |
| demolisher | 4 | `art/ranks-grow-484/img/final/demolisher-4.png` | 1438 | 1448 | 804 | 93 | 0.487 | 0.406 | 0.049 |
| marine | 1 | `art/brand-v2/img/ranks-final-marine-2.png` (cropped to alpha) | 618 | 1283 | 392 | 138 | - | - | - |
| marine | 2 | `art/ranks-grow-484/img/final/marine-2.png` | 812 | 1476 | 507 | 175 | 0.622 | 0.402 | 0.092 |
| marine | 3 | `art/ranks-grow-484/img/final/marine-3.png` | 725 | 1469 | 447 | 191 | 0.628 | 0.393 | 0.108 |
| marine | 4 | `art/ranks-grow-484/img/final/marine-4.png` | 944 | 1516 | 503 | 216 | 0.514 | 0.384 | 0.072 |


## 3. Hangar, 844 x 390

| rank | look | scale | face x | x | y | w | h | fire push left | fire push right |
|---|---|---|---|---|---|---|---|---|---|
| rookie | 1 | 0.3134 | 132 | 22 | 62 | 193 | 403 | - | - |
| rookie | 2 | 0.2715 | 132 | 1 | 63 | 217 | 402 | 21 | 0 |
| rookie | 3 | 0.2899 | 132 | -48 | 49 | 328 | 416 | 76 | 28 |
| rookie | 4 | 0.2918 | 132 | -56 | 53 | 380 | 423 | 71 | 14 |
| gunner | 1 | 0.3097 | 132 | 20 | 63 | 213 | 402 | - | - |
| gunner | 2 | 0.2766 | 132 | -34 | 53 | 327 | 412 | 93 | 87 |
| gunner | 3 | 0.2778 | 132 | -42 | 52 | 354 | 413 | 95 | 95 |
| gunner | 4 | 0.2261 | 155 | 2 | 54 | 290 | 336 | 79 | 64 |
| corporal | 1 | 0.3110 | 132 | 3 | 60 | 224 | 405 | - | - |
| corporal | 2 | 0.2735 | 132 | -3 | 59 | 230 | 406 | 41 | 0 |
| corporal | 3 | 0.2877 | 132 | 1 | 49 | 291 | 416 | 37 | 88 |
| corporal | 4 | 0.2986 | 132 | -41 | 45 | 340 | 431 | 81 | 93 |
| sergeant | 1 | 0.3095 | 132 | 16 | 64 | 221 | 401 | - | - |
| sergeant | 2 | 0.2749 | 132 | -23 | 57 | 299 | 408 | 76 | 67 |
| sergeant | 3 | 0.2857 | 132 | -21 | 57 | 297 | 408 | 77 | 68 |
| sergeant | 4 | 0.2872 | 132 | -70 | 47 | 382 | 429 | 79 | 95 |
| demolisher | 1 | 0.3103 | 132 | 14 | 64 | 224 | 401 | - | - |
| demolisher | 2 | 0.2690 | 132 | 23 | 66 | 225 | 399 | 15 | 21 |
| demolisher | 3 | 0.2758 | 132 | -31 | 65 | 301 | 400 | 87 | 35 |
| demolisher | 4 | 0.2828 | 132 | -95 | 67 | 407 | 409 | 62 | 95 |
| marine | 1 | 0.3249 | 132 | 5 | 48 | 201 | 417 | - | - |
| marine | 2 | 0.2859 | 132 | -13 | 43 | 232 | 422 | 44 | 0 |
| marine | 3 | 0.2911 | 132 | 2 | 37 | 211 | 428 | 52 | 3 |
| marine | 4 | 0.2947 | 132 | -16 | 29 | 278 | 447 | 76 | 46 |


## 3. Hangar, 667 x 375

| rank | look | scale | face x | x | y | w | h | fire push left | fire push right |
|---|---|---|---|---|---|---|---|---|---|
| rookie | 1 | 0.3134 | 132 | 22 | 62 | 193 | 403 | - | - |
| rookie | 2 | 0.2715 | 132 | 1 | 63 | 217 | 402 | 36 | 3 |
| rookie | 3 | 0.2899 | 132 | -48 | 49 | 328 | 416 | 77 | 23 |
| rookie | 4 | 0.2918 | 96 | -92 | 53 | 380 | 423 | 74 | 68 |
| gunner | 1 | 0.3097 | 132 | 20 | 63 | 213 | 402 | - | - |
| gunner | 2 | 0.2766 | 121 | -45 | 53 | 327 | 412 | 93 | 89 |
| gunner | 3 | 0.2778 | 103 | -72 | 52 | 354 | 413 | 95 | 95 |
| gunner | 4 | 0.2261 | 140 | -13 | 39 | 290 | 336 | 79 | 64 |
| corporal | 1 | 0.3110 | 132 | 3 | 60 | 224 | 405 | - | - |
| corporal | 2 | 0.2735 | 132 | -3 | 59 | 230 | 406 | 62 | 0 |
| corporal | 3 | 0.2877 | 121 | -9 | 49 | 291 | 416 | 57 | 88 |
| corporal | 4 | 0.2986 | 114 | -58 | 45 | 340 | 431 | 75 | 93 |
| sergeant | 1 | 0.3095 | 132 | 16 | 64 | 221 | 401 | - | - |
| sergeant | 2 | 0.2749 | 132 | -23 | 57 | 299 | 408 | 82 | 72 |
| sergeant | 3 | 0.2857 | 132 | -21 | 57 | 297 | 408 | 80 | 71 |
| sergeant | 4 | 0.2872 | 101 | -100 | 47 | 382 | 429 | 88 | 95 |
| demolisher | 1 | 0.3103 | 132 | 14 | 64 | 224 | 401 | - | - |
| demolisher | 2 | 0.2690 | 132 | 23 | 66 | 225 | 399 | 32 | 36 |
| demolisher | 3 | 0.2758 | 132 | -31 | 65 | 301 | 400 | 89 | 28 |
| demolisher | 4 | 0.2828 | 103 | -125 | 67 | 407 | 409 | 95 | 95 |
| marine | 1 | 0.3249 | 132 | 5 | 48 | 201 | 417 | - | - |
| marine | 2 | 0.2859 | 132 | -13 | 43 | 232 | 422 | 40 | 0 |
| marine | 3 | 0.2911 | 132 | 2 | 37 | 211 | 428 | 54 | 3 |
| marine | 4 | 0.2947 | 132 | -16 | 29 | 278 | 447 | 76 | 46 |


## 3. Hangar, 852 x 393 with a notch of 59 px at each side

| rank | look | scale | face x | x | y | w | h | fire push left | fire push right |
|---|---|---|---|---|---|---|---|---|---|
| rookie | 1 | 0.3134 | 191 | 81 | 62 | 193 | 403 | - | - |
| rookie | 2 | 0.2715 | 191 | 60 | 63 | 217 | 402 | 17 | 0 |
| rookie | 3 | 0.2899 | 191 | 11 | 49 | 328 | 416 | 76 | 29 |
| rookie | 4 | 0.2918 | 155 | -33 | 53 | 380 | 423 | 71 | 6 |
| gunner | 1 | 0.3097 | 191 | 79 | 63 | 213 | 402 | - | - |
| gunner | 2 | 0.2766 | 180 | 14 | 53 | 327 | 412 | 93 | 86 |
| gunner | 3 | 0.2778 | 162 | -13 | 52 | 354 | 413 | 95 | 95 |
| gunner | 4 | 0.2261 | 214 | 61 | 57 | 290 | 336 | 79 | 64 |
| corporal | 1 | 0.3110 | 191 | 62 | 60 | 224 | 405 | - | - |
| corporal | 2 | 0.2735 | 191 | 56 | 59 | 230 | 406 | 41 | 0 |
| corporal | 3 | 0.2877 | 180 | 50 | 49 | 291 | 416 | 37 | 88 |
| corporal | 4 | 0.2986 | 173 | 1 | 45 | 340 | 431 | 81 | 93 |
| sergeant | 1 | 0.3095 | 191 | 75 | 64 | 221 | 401 | - | - |
| sergeant | 2 | 0.2749 | 191 | 36 | 57 | 299 | 408 | 75 | 67 |
| sergeant | 3 | 0.2857 | 191 | 38 | 57 | 297 | 408 | 75 | 65 |
| sergeant | 4 | 0.2872 | 160 | -41 | 47 | 382 | 429 | 76 | 95 |
| demolisher | 1 | 0.3103 | 191 | 73 | 64 | 224 | 401 | - | - |
| demolisher | 2 | 0.2690 | 191 | 82 | 66 | 225 | 399 | 11 | 17 |
| demolisher | 3 | 0.2758 | 191 | 28 | 65 | 301 | 400 | 86 | 36 |
| demolisher | 4 | 0.2828 | 162 | -66 | 67 | 407 | 409 | 62 | 95 |
| marine | 1 | 0.3249 | 191 | 64 | 48 | 201 | 417 | - | - |
| marine | 2 | 0.2859 | 191 | 46 | 43 | 232 | 422 | 44 | 0 |
| marine | 3 | 0.2911 | 191 | 61 | 37 | 211 | 428 | 51 | 3 |
| marine | 4 | 0.2947 | 191 | 43 | 29 | 278 | 447 | 65 | 46 |


Rule behind the tables: scale = 372 x (1.03 for look 4, else 1) / (h - eyes); eyes at screen y 93. Face x = 132, moved left until the picture ends at 332 (844) or 282 (667, notch), never left of 108 (844) or 96; with a notch then + 59. Exception Gunner look 4: scale 336 / h, bottom on the bottom edge, face x 155 / 140 (667) / 214 (notch).

## 4. Versus, 844 x 390: name band top y 268, 62 high

| rank | look | scale | x own (left) | x opponent (right, mirrored) | y | w | h | fire push own | fire push opponent |
|---|---|---|---|---|---|---|---|---|---|
| rookie | 1 | 0.2999 | 24 | 635 | 42 | 184 | 386 | - | - |
| rookie | 2 | 0.2599 | 5 | 632 | 43 | 208 | 385 | 0 | 0 |
| rookie | 3 | 0.2775 | -42 | 573 | 30 | 314 | 398 | 72 | 72 |
| rookie | 4 | 0.2793 | -50 | 530 | 34 | 364 | 405 | 65 | 65 |
| gunner | 1 | 0.2964 | 23 | 617 | 44 | 204 | 384 | - | - |
| gunner | 2 | 0.2647 | -29 | 560 | 33 | 313 | 395 | 84 | 84 |
| gunner | 3 | 0.2659 | -37 | 543 | 33 | 338 | 395 | 94 | 95 |
| gunner | 4 | 0.2100 | -12 | 587 | 0 | 269 | 312 | 70 | 70 |
| corporal | 1 | 0.2977 | 7 | 623 | 41 | 214 | 387 | - | - |
| corporal | 2 | 0.2618 | 1 | 623 | 40 | 220 | 388 | 29 | 29 |
| corporal | 3 | 0.2753 | 5 | 560 | 30 | 279 | 398 | 25 | 26 |
| corporal | 4 | 0.2858 | -35 | 554 | 26 | 326 | 413 | 75 | 75 |
| sergeant | 1 | 0.2962 | 19 | 614 | 44 | 211 | 384 | - | - |
| sergeant | 2 | 0.2631 | -18 | 576 | 38 | 287 | 390 | 67 | 67 |
| sergeant | 3 | 0.2734 | -17 | 576 | 37 | 284 | 391 | 40 | 40 |
| sergeant | 4 | 0.2749 | -63 | 541 | 28 | 366 | 410 | 6 | 7 |
| demolisher | 1 | 0.2969 | 17 | 612 | 45 | 214 | 383 | - | - |
| demolisher | 2 | 0.2574 | 26 | 603 | 46 | 215 | 382 | 0 | 0 |
| demolisher | 3 | 0.2639 | -26 | 582 | 46 | 288 | 382 | 66 | 67 |
| demolisher | 4 | 0.2706 | -88 | 542 | 47 | 389 | 392 | 70 | 70 |
| marine | 1 | 0.3109 | 8 | 644 | 29 | 192 | 399 | - | - |
| marine | 2 | 0.2736 | -9 | 631 | 24 | 222 | 404 | 40 | 40 |
| marine | 3 | 0.2786 | 5 | 637 | 19 | 202 | 409 | 48 | 48 |
| marine | 4 | 0.2821 | -12 | 590 | 11 | 266 | 428 | 59 | 60 |


## 4. Versus, 667 x 375: name band top y 250, 62 high

| rank | look | scale | x own (left) | x opponent (right, mirrored) | y | w | h | fire push own | fire push opponent |
|---|---|---|---|---|---|---|---|---|---|
| rookie | 1 | 0.2864 | 7 | 484 | 39 | 176 | 369 | - | - |
| rookie | 2 | 0.2482 | -12 | 480 | 40 | 198 | 368 | 0 | 0 |
| rookie | 3 | 0.2650 | -57 | 424 | 28 | 299 | 380 | 66 | 66 |
| rookie | 4 | 0.2667 | -64 | 383 | 31 | 348 | 387 | 59 | 59 |
| gunner | 1 | 0.2831 | 6 | 466 | 41 | 195 | 367 | - | - |
| gunner | 2 | 0.2528 | -43 | 412 | 31 | 299 | 377 | 77 | 77 |
| gunner | 3 | 0.2539 | -51 | 395 | 30 | 323 | 378 | 87 | 87 |
| gunner | 4 | 0.2060 | -32 | 434 | 0 | 264 | 306 | 67 | 67 |
| corporal | 1 | 0.2843 | -10 | 472 | 38 | 204 | 370 | - | - |
| corporal | 2 | 0.2500 | -16 | 472 | 37 | 210 | 371 | 25 | 25 |
| corporal | 3 | 0.2630 | -11 | 412 | 28 | 266 | 380 | 21 | 22 |
| corporal | 4 | 0.2730 | -50 | 406 | 24 | 311 | 394 | 69 | 68 |
| sergeant | 1 | 0.2829 | 2 | 463 | 41 | 202 | 367 | - | - |
| sergeant | 2 | 0.2513 | -33 | 427 | 35 | 274 | 373 | 60 | 60 |
| sergeant | 3 | 0.2611 | -32 | 427 | 35 | 272 | 373 | 35 | 35 |
| sergeant | 4 | 0.2625 | -76 | 394 | 26 | 349 | 392 | 3 | 3 |
| demolisher | 1 | 0.2836 | 0 | 462 | 42 | 205 | 366 | - | - |
| demolisher | 2 | 0.2458 | 8 | 453 | 43 | 206 | 365 | 0 | 0 |
| demolisher | 3 | 0.2520 | -41 | 432 | 43 | 275 | 365 | 60 | 60 |
| demolisher | 4 | 0.2585 | -100 | 395 | 44 | 372 | 374 | 64 | 64 |
| marine | 1 | 0.2969 | -8 | 492 | 27 | 184 | 381 | - | - |
| marine | 2 | 0.2613 | -24 | 479 | 22 | 212 | 386 | 34 | 34 |
| marine | 3 | 0.2660 | -11 | 485 | 17 | 193 | 391 | 43 | 43 |
| marine | 4 | 0.2694 | -28 | 440 | 10 | 254 | 408 | 54 | 54 |


## 4. Versus, 852 x 393 with a notch (not drawn as a frame; follows the same rule): name band top y 268, 62 high

| rank | look | scale | x own (left) | x opponent (right, mirrored) | y | w | h | fire push own | fire push opponent |
|---|---|---|---|---|---|---|---|---|---|
| rookie | 1 | 0.2864 | 66 | 610 | 39 | 176 | 369 | - | - |
| rookie | 2 | 0.2482 | 47 | 606 | 40 | 198 | 368 | 0 | 0 |
| rookie | 3 | 0.2650 | 2 | 550 | 28 | 299 | 380 | 83 | 83 |
| rookie | 4 | 0.2667 | -5 | 509 | 31 | 348 | 387 | 58 | 58 |
| gunner | 1 | 0.2831 | 65 | 592 | 41 | 195 | 367 | - | - |
| gunner | 2 | 0.2528 | 16 | 538 | 31 | 299 | 377 | 74 | 74 |
| gunner | 3 | 0.2539 | 8 | 521 | 30 | 323 | 378 | 78 | 78 |
| gunner | 4 | 0.2060 | 27 | 560 | 0 | 264 | 306 | 68 | 68 |
| corporal | 1 | 0.2843 | 49 | 598 | 38 | 204 | 370 | - | - |
| corporal | 2 | 0.2500 | 44 | 598 | 37 | 210 | 371 | 21 | 21 |
| corporal | 3 | 0.2630 | 48 | 538 | 28 | 266 | 380 | 17 | 17 |
| corporal | 4 | 0.2730 | 9 | 532 | 24 | 311 | 394 | 69 | 68 |
| sergeant | 1 | 0.2829 | 61 | 589 | 41 | 202 | 367 | - | - |
| sergeant | 2 | 0.2513 | 26 | 553 | 35 | 274 | 373 | 60 | 60 |
| sergeant | 3 | 0.2611 | 27 | 553 | 35 | 272 | 373 | 36 | 36 |
| sergeant | 4 | 0.2625 | -17 | 520 | 26 | 349 | 392 | 4 | 4 |
| demolisher | 1 | 0.2836 | 59 | 588 | 42 | 205 | 366 | - | - |
| demolisher | 2 | 0.2458 | 67 | 579 | 43 | 206 | 365 | 0 | 0 |
| demolisher | 3 | 0.2520 | 18 | 558 | 43 | 275 | 365 | 45 | 45 |
| demolisher | 4 | 0.2585 | -41 | 521 | 44 | 372 | 374 | 65 | 65 |
| marine | 1 | 0.2969 | 51 | 618 | 27 | 184 | 381 | - | - |
| marine | 2 | 0.2613 | 35 | 605 | 22 | 212 | 386 | 34 | 34 |
| marine | 3 | 0.2660 | 48 | 611 | 17 | 193 | 391 | 43 | 43 |
| marine | 4 | 0.2694 | 31 | 566 | 10 | 254 | 408 | 48 | 48 |


Versus: face x = 130 (108 when the width between the notches is under 750) from your side; eyes y 72 (68); scale = 356 (340) x boost / (h - eyes). The picture fades out: alpha = clamp((0.96 - y/h) / 0.3, 0, 1). Exception Gunner look 4 (either side): scale 0.21 (0.206), top y 0, alpha = clamp((1.02 - y/h) / 0.14, 0, 1). Fire: only the outer half.

## 5. Profile (behind the ladder and the tiles, no fire)

| rank | look | x | y | w | h | 667 x | 667 y | 667 w | 667 h | notch x | notch y | notch w | notch h |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| rookie | 1 | -1 | 63 | 177 | 371 | -25 | 65 | 166 | 347 | 38 | 63 | 177 | 371 |
| rookie | 2 | -20 | 64 | 199 | 370 | -43 | 66 | 187 | 346 | 19 | 64 | 199 | 370 |
| rookie | 3 | -66 | 51 | 301 | 383 | -85 | 54 | 282 | 358 | -27 | 51 | 301 | 383 |
| rookie | 4 | -73 | 55 | 350 | 389 | -92 | 58 | 327 | 364 | -34 | 55 | 350 | 389 |
| gunner | 1 | -3 | 65 | 196 | 369 | -26 | 66 | 183 | 346 | 36 | 65 | 196 | 369 |
| gunner | 2 | -52 | 55 | 301 | 379 | -73 | 57 | 281 | 355 | -13 | 55 | 301 | 379 |
| gunner | 3 | -60 | 54 | 325 | 380 | -80 | 57 | 304 | 355 | -21 | 54 | 325 | 380 |
| gunner | 4 | -75 | 62 | 330 | 383 | -93 | 64 | 309 | 358 | -36 | 62 | 330 | 383 |
| corporal | 1 | -18 | 62 | 206 | 372 | -41 | 64 | 192 | 348 | 21 | 62 | 206 | 372 |
| corporal | 2 | -24 | 61 | 211 | 373 | -46 | 63 | 198 | 349 | 15 | 61 | 211 | 373 |
| corporal | 3 | -20 | 52 | 268 | 382 | -42 | 54 | 251 | 358 | 19 | 52 | 268 | 382 |
| corporal | 4 | -59 | 48 | 313 | 396 | -79 | 51 | 293 | 371 | -20 | 48 | 313 | 396 |
| sergeant | 1 | -7 | 65 | 203 | 369 | -30 | 67 | 190 | 345 | 32 | 65 | 203 | 369 |
| sergeant | 2 | -42 | 59 | 275 | 375 | -63 | 61 | 258 | 351 | -3 | 59 | 275 | 375 |
| sergeant | 3 | -41 | 59 | 273 | 375 | -62 | 61 | 256 | 351 | -2 | 59 | 273 | 375 |
| sergeant | 4 | -85 | 50 | 351 | 394 | -103 | 53 | 329 | 369 | -46 | 50 | 351 | 394 |
| demolisher | 1 | -8 | 66 | 206 | 368 | -31 | 67 | 193 | 345 | 31 | 66 | 206 | 368 |
| demolisher | 2 | 0 | 67 | 207 | 367 | -24 | 69 | 193 | 343 | 39 | 67 | 207 | 367 |
| demolisher | 3 | -50 | 67 | 277 | 367 | -70 | 68 | 259 | 344 | -11 | 67 | 277 | 367 |
| demolisher | 4 | -109 | 68 | 374 | 376 | -126 | 69 | 350 | 352 | -70 | 68 | 374 | 376 |
| marine | 1 | -17 | 51 | 185 | 383 | -40 | 53 | 173 | 359 | 22 | 51 | 185 | 383 |
| marine | 2 | -33 | 46 | 213 | 388 | -55 | 49 | 200 | 363 | 6 | 46 | 213 | 388 |
| marine | 3 | -20 | 41 | 194 | 393 | -42 | 44 | 182 | 368 | 19 | 41 | 194 | 393 |
| marine | 4 | -36 | 33 | 256 | 411 | -58 | 37 | 239 | 384 | 3 | 33 | 256 | 411 |


## 6. Tour of Duty (the figure on your place in the line, no fire)

| rank | look | scale | x minus marker x | y | w | h shown (cut at y 266) |
|---|---|---|---|---|---|---|
| rookie | 1 | 0.1559 | -55 | 68 | 96 | 198 |
| rookie | 2 | 0.1350 | -65 | 69 | 108 | 197 |
| rookie | 3 | 0.1442 | -90 | 62 | 163 | 204 |
| rookie | 4 | 0.1451 | -94 | 64 | 189 | 202 |
| gunner | 1 | 0.1540 | -55 | 69 | 106 | 197 |
| gunner | 2 | 0.1375 | -82 | 64 | 163 | 202 |
| gunner | 3 | 0.1382 | -87 | 64 | 176 | 202 |
| gunner | 4 | 0.1393 | -94 | 68 | 179 | 198 |
| corporal | 1 | 0.1547 | -64 | 68 | 111 | 198 |
| corporal | 2 | 0.1360 | -67 | 67 | 114 | 199 |
| corporal | 3 | 0.1431 | -65 | 62 | 145 | 204 |
| corporal | 4 | 0.1485 | -86 | 60 | 169 | 206 |
| sergeant | 1 | 0.1539 | -58 | 70 | 110 | 196 |
| sergeant | 2 | 0.1367 | -77 | 66 | 149 | 200 |
| sergeant | 3 | 0.1421 | -76 | 66 | 148 | 200 |
| sergeant | 4 | 0.1428 | -100 | 61 | 190 | 205 |
| demolisher | 1 | 0.1543 | -59 | 70 | 111 | 196 |
| demolisher | 2 | 0.1338 | -54 | 71 | 112 | 195 |
| demolisher | 3 | 0.1371 | -81 | 70 | 150 | 196 |
| demolisher | 4 | 0.1406 | -113 | 71 | 202 | 195 |
| marine | 1 | 0.1616 | -63 | 62 | 100 | 204 |
| marine | 2 | 0.1422 | -72 | 59 | 115 | 207 |
| marine | 3 | 0.1448 | -65 | 56 | 105 | 210 |
| marine | 4 | 0.1466 | -74 | 52 | 138 | 214 |


The same on every screen size; only the marker x differs.

## 7. Rewards panel (figure under the panel and the scrim)

Face x 108, eyes y 93, hangar scale (section 3), fire floor y 345. The panel is 318 high from y 68 and stays centred.

## 8. Portraits

Look 1: today's portrait (`tools/images/rank_pictures.py`). Looks 2 to 4: square, side = 0.27 x (h - eyes), centred on cx, top = eyes - 0.45 x side; ground a vertical gradient #70767A to #44494C. Name plate 53 px, profile 46 px, Tour PROFILE button 32 px. A look not reached: fill #0B0D0F on #22272B with a 3 px edge #6B727A from the alpha of the head.

## 9. Fire and smoke

| item | value |
|---|---|
| look 1 | none |
| looks 2, 3, 4 | the same strength |
| where | behind the figure; one sprite 360 x 240, floor line 20 above its bottom = screen height - 45 (versus: - 48); left half: x = face x - 180 - push left; right half: x = face x + push right; y = floor + 20 - 240 |
| push | max(0, distance from face x to the figure's edge at y floor - 25, minus 72), at most 95 (in the tables) |
| smoke, hangar and rewards | left of the figure only, alpha x 0.65 (right is the tank) |
| smoke, versus | the outer side |
| fierce | 7 smoke puffs 60-105 px, 7 flames 21-54 px high, 46 floor embers, 34 rising to 185 px |
| nearly out | 4 puffs 46-70 px, no flames, 22 floor embers, 6 rising to 70 px |
| decay since the last battle | strength 100 % at 0 h, 60 % at 1 h, 30 % at 24 h, 15 % at 7 days, never 0; a loss never lowers it |
| how | cross-fade: opacity of fierce = strength, of nearly out = 1 - strength |


## 10. After a battle: the change of look

| t (s) | what |
|---|---|
| 0.0 | line: "New look!" (gold); scrim lifts left of the panel; sparks start behind the figure (30, reach 112 px, centre face x - 12, y 200) |
| 0.6 - 1.1 | blast behind the figure 380 x 380, centre face x, y 215; the new picture as a shadow (#0A0806, alpha 0.86); 60 sparks, reach 165 |
| 1.2 | new look stands, fire fierce, 18 sparks fading, reach 130; name plate portrait changes |
| two or three looks in one battle | repeat 0.0 - 1.2 once per look, each in turn; stay on the highest |
| promotion | first the old rank's new looks (as above), hold 0.8 s, then today's promotion screen (J10c) with the new rank's look 1 |
| close button | works at any moment and skips the rest; the hangar shows the end state; shown once per battle |


Rewards line under Parts: "Destroyed | N this battle | M to your next look"; at look 4: "Top look reached"; Commander and higher: no line.

Profile: "destroyed as <Rank>" with this rank's count, "M to the next" or "All four reached", the line "Every new rank starts over.", portraits labelled start and the three steps; a tile with the total "destroyed in all".

## 11. Promotion screen (J10c) with looks

| figure | picture | middle x | top y | height | width |
|---|---|---|---|---|---|
| new rank | its look 1 | 122 | 18 | 372 | from the picture's ratio |
| old rank, stepping back | its highest reached look, emblem on its patch | 58 | 4 | 335 | from the picture's ratio |

Same layer order as J10c today (old behind new). No fire.

## 12. Look 1 with the game's own figure-<rank>.webp

The look 1 rows above are measured on the cut final cropped to its alpha box (`ranks-final-*.png`). The game's webp is the same picture scaled and padded (`tools/images/rank_pictures.py`). For any row (x, y, scale): webp scale = scale / k; webp x = x - ox x scale / k; webp y = y - oy x scale / k; webp w = 610 x scale / k; webp h = H x scale / k.

| rank | k | ox | oy | W | H |
|---|---|---|---|---|---|
| rookie | 0.9200 | 22.0 | 0.0 | 610 | 1184 |
| gunner | 0.8866 | 0.0 | 0.0 | 610 | 1150 |
| corporal | 0.8484 | 0.0 | 0.0 | 610 | 1123 |
| sergeant | 0.8543 | 0.0 | 0.0 | 610 | 1123 |
| demolisher | 0.8449 | 0.0 | 0.0 | 610 | 1123 |
| marine | 0.9200 | 20.0 | 0.0 | 610 | 1180 |

## 13. What was drawn and what follows from the rule only

- Drawn in FigCraft: hangar 844 (all six ranks look 4, Corporal 1 to 4, Marine 2 to 4), 667 and notch for Rookie and Demolisher look 4, 667 for Marine look 4; versus Gunner 4 against Demolisher 4 (844, 667); rewards at 844; profile and Tour of Duty of a Corporal at 844.
- Not drawn, computed only: every other row, among them Gunner look 4 at 667 and notch, versus with a notch, and the profile at 667 and notch.
- Commander and higher: the profile (J05d), the rewards (J10a) and the hangar stay as they are today. No steps, no row of looks, no line.
- Name plate at a promotion: it shows the new rank and its portrait from the first moment, also while the old rank's last look plays.

## 14. Narrow screens: under 740 px wide in landscape (J10aa to J10ac, drawn at 667 x 375)

Only when the battle reached a new look. Without one the panel is there at once. From 740 px wide on: section 10.

| t (s) | what |
|---|---|
| 0.0 | the hangar dimmed (#0D1013, alpha 0.72) over everything but the figure; the figure lit, in the old look, at its hangar place (section 3); no panel; sparks start |
| 0.6 - 1.1 | blast and shadow as in section 10, centred on the figure's face x |
| 1.2 | the new look stands, fire fierce; name plate portrait changes |
| 1.2 x n + 0.4 | the panel comes in with everything filled in (n = number of new looks, each 1.2 s, one after the other); 1.6 s for one look, 2.8 s for two, 4.0 s for three |
| any tap | skips to the panel at once, with the figure in its last look; the tap does nothing else |
| promotion with a new look | the old rank's looks play without panel; then the "You earned" panel comes in as in J10ac (same timing), so the points are seen; then on to the promotion the way a wide screen does (section 10: J10c with the new rank's look 1) |

| item at 667 x 375 | value |
|---|---|
| panel | 486 x 318, x 90.5, y 48 (bottom 366); as J10 otherwise |
| layer order | hangar and its plates and buttons, dim, blast, sparks, figure, (fire behind the figure), panel |
| fire floor y | 330 |
