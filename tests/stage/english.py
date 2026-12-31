"""The made-up conversations in English, line by line."""

ENGLISH = {
    "| 화면 | 전 | 후 | 줄어든 만큼 | 메모 |": "| Page | Before | After | Saved | Note |",
    "| 상품 목록 | 2.4초 | 0.9초 | 62% | 그림을 보일 때만 불러와요 |": "| Products | 2.4 s | 0.9 s | 62% | Pictures load only when they show |",
    "| 장바구니 | 1.8초 | 0.7초 | 61% | `useCart`를 한 번만 불러요 |": "| Cart | 1.8 s | 0.7 s | 61% | Calls `useCart` only once |",
    "| 결제 | 3.1초 | **1.1초** | 65% | 카드 스크립트를 뒤로 미뤘어요 |": "| Checkout | 3.1 s | **1.1 s** | 65% | The card script comes later |",
    "| 주문 내역 | 1.2초 | 1.1초 | 8% | 거의 그대로예요 |": "| Orders | 1.2 s | 1.1 s | 8% | Hardly changed |",
    "결제 화면이 **3.1초에서 1.1초로** 빨라졌어요. 느렸던 이유는 카드 스크립트가 화면보다 먼저 내려오고 있어서였어요.":
        "Checkout now opens in **1.1 seconds instead of 3.1**. It was slow because the card script loaded before the page did.",
    "바꾼 핵심은 이거예요. 버튼에 손이 닿을 때 스크립트를 받기 시작해요.": "This is the change that matters. The script starts to load when the pointer nears the button.",
    "아직 필요 없으면 받지 않아요": "Not needed yet",
    "결제 화면이 뜨는 시간, 최근 7일": "Time until checkout shows, last 7 days",
    "### 확인한 것": "### Checked",
    "- 테스트 48개가 모두 통과했어요": "- All 48 tests pass",
    "- 느린 3G에서도 버튼이 먼저 눌려요": "- The button works first, even on slow 3G",
    "- 카드 회사가 답하지 않으면 [다시 시도하기](https://example.com)가 떠요": "- If the card company doesn't answer, [Try again](https://example.com) shows up",
    "하나만 정해 주세요. 주문 내역은 서버 쪽을 고쳐야 더 빨라지는데, 이번에 같이 할까요?":
        "One thing for you to decide: orders can only get faster on the server. Shall I do that now too?",
    "결제 화면이 너무 늦게 떠. 왜 그런지 찾아서 고쳐 주고, 전후를 표로 보여 줘.": "Checkout opens too slowly. Find out why, fix it, and show me before and after in a table.",
    "먼저 화면이 뜰 때 무엇을 받는지 본다. 카드 스크립트가 의심스럽다.": "First see what loads when the page opens. The card script looks suspicious.",
    "먼저 무엇이 화면을 붙잡고 있는지 볼게요.": "Let me see what holds the page up first.",
    "찾았어요. 카드 회사의 스크립트를 다 받을 때까지 화면이 기다리고 있었어요. 필요할 때 받도록 바꿀게요.":
        "Found it. The page waited until the whole card script was there. I'll load it when it is needed.",
    "주문 조회가 느린 곳 찾기": "Find where orders are slow",
    "색인 더하기": "Add an index",
    "한 번에 20개씩만 읽게 바꾸기": "Read only 20 at a time",
    "테스트하고 전후 비교하기": "Test, and compare before and after",
    "응, 주문 내역도 같이 해 줘. 데이터베이스는 건드리기 전에 물어봐 줘.": "Yes, do the orders too. Ask me before you touch the database.",
    "좋아요. 서버에서 주문을 어떻게 읽는지부터 볼게요.": "Sure. I'll start with how the server reads the orders.",
    "주문 21만 건을 매번 처음부터 끝까지 읽고 있었어요. 색인을 더하면 바로 찾을 수 있어요.":
        "It read all 210,000 orders from start to end every time. With an index it finds them at once.",
    "이제 한 번에 20개씩만 읽도록 바꾸고 테스트를 돌려 볼게요.": "Now I'll read only 20 at a time and run the tests.",
    "상품 사진이 너무 무거워. 보기에는 그대로 두고 줄여 줘.": "The product photos are too heavy. Make them smaller without a visible change.",
    "사진의 크기와 형식을 먼저 본다.": "Look at their sizes and formats first.",
    "사진이 모두 412 MB예요. 화면에서 쓰는 것보다 두 배 크게 저장돼 있어서, 크기를 맞추고 형식을 바꿀게요.":
        "The photos take 412 MB. They are saved twice as large as they are shown, so I'll fit the size and change the format.",
    "발표 자료를 어떤 순서로 보여 주면 좋을까?": "What would be a good order for my slides?",
    "# 발표": "# Talk", "1. 소개": "1. Intro", "2. 숫자": "2. Numbers", "3. 시연": "3. Demo",
    "시연을 앞으로 옮기는 게 좋아요.": "I'd move the demo to the front.",
    "1. **시연**: 무엇이 달라졌는지 먼저 보여 줘요": "1. **Demo**: show what is different first",
    "2. **숫자**: 왜 중요한지 알려 줘요": "2. **Numbers**: say why it matters",
    "3. **다음 일**: 부탁할 것을 하나만 말해요": "3. **Next**: ask for one thing only",
    "지난주 회의록을 세 줄로 줄여 줘.": "Sum up last week's minutes in three lines.",
    "1. 출시는 1월 둘째 주예요.": "1. We launch in the second week of January.",
    "2. 결제 화면은 이번 주에 끝내요.": "2. Checkout is done this week.",
    "3. 번역은 밖에 맡겨요.": "3. Translation goes to an agency.",
    "결제 화면 빠르게 하기": "Make checkout faster", "상품 사진 줄이기": "Shrink product photos",
    "회의록 세 줄 요약": "Minutes in three lines", "발표 자료 순서 잡기": "Order of my slides",
    "주문 내역 빠르게 하기": "Make orders faster",
    "느린 3G에서는 얼마나 빨라졌어?": "How much faster is it on slow 3G?", "그건 어떻게 쟀어?": "How did you measure that?",
    "3G에서 버튼이 처음 눌리기까지 걸린 시간이에요. 고치기 전에는 **8.4초**, 지금은 **2.6초**예요.":
        "It is the time until the button first works on 3G. It was **8.4 seconds** before, and is **2.6** now.",
    "스크립트를 기다리지 않게 되면서 그만큼 줄었어요.": "That much is gone because nothing waits for the script any more.",
    "세 번씩 재서 가운데 값을 썼어요.": "I measured three times and took the middle one.",
    "| 잰 순서 | 전 | 후 |": "| Run | Before | After |",
    "| 첫 번째 | 8.4초 | 2.7초 |": "| First | 8.4 s | 2.7 s |",
    "| 두 번째 | 8.1초 | 2.6초 |": "| Second | 8.1 s | 2.6 s |",
    "| 세 번째 | 8.6초 | 2.4초 |": "| Third | 8.6 s | 2.4 s |",
    "쇼핑몰": "Shop", "주문 서버": "Order server", "메모": "Notes",
    "주문 내역도 빠르게 해 달라고 해 줘": "Ask it to make the orders faster too",
    "네, 맡겼어요. 끝나면 알려 드릴게요.": "Done, it's on it. I'll tell you when it is finished.",
}  # fmt: skip


def english(text):
    for korean in sorted(ENGLISH, key=len, reverse=True):
        text = text.replace(korean, ENGLISH[korean])
    return text
