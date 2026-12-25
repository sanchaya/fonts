// "Compare" button under every font card on the home page, and the bar that opens /compare.
(function () {
    var key = 'compareFonts', max = 4
    var bar = document.createElement('div')
    bar.className = 'compare-bar'
    bar.hidden = true
    bar.innerHTML = '<span role="status"></span><a class="compare-go">Compare</a><button type="button" class="compare-clear">Clear</button>'

    function picked() {
        try { return JSON.parse(sessionStorage.getItem(key)) || [] } catch (e) { return [] }
    }
    function save(list) {
        try { sessionStorage.setItem(key, JSON.stringify(list)) } catch (e) {}
        paint()
    }
    function paint() {
        var list = picked()
        document.querySelectorAll('.compare-add').forEach(function (b) {
            var on = list.indexOf(b.dataset.font) > -1
            b.setAttribute('aria-pressed', on)
            b.textContent = on ? '✓ Added' : '+ Compare'
            b.disabled = !on && list.length >= max
        })
        bar.hidden = !list.length
        document.body.classList.toggle('comparing', !!list.length)
        bar.querySelector('span').textContent = list.length < 2 ? 'Pick one more font' : list.length + ' fonts picked'
        var go = bar.querySelector('a')
        go.hidden = list.length < 2
        go.href = '/compare?fonts=' + list.map(encodeURIComponent).join(',')
        var support = document.getElementById('support-bar')
        bar.style.bottom = (support ? support.offsetHeight : 0) + 12 + 'px'
    }
    function decorate() {
        var added = false
        document.querySelectorAll('.fonts-cnt > a, .sanchaya-fonts-grid > a').forEach(function (card) {
            // a button may not sit inside a link, so both go in a wrapper
            var wrap = document.createElement('div'), button = document.createElement('button')
            var name = card.querySelector('.family-name').textContent
            wrap.className = 'compare-wrap'
            button.type = 'button'
            button.className = 'compare-add'
            button.dataset.font = decodeURIComponent(card.getAttribute('href').split('/family/')[1])
            button.setAttribute('aria-label', 'Compare ' + name)
            button.addEventListener('click', function () {
                var list = picked(), i = list.indexOf(button.dataset.font)
                if (i > -1) list.splice(i, 1)
                else if (list.length < max) list.push(button.dataset.font)
                save(list)
            })
            card.parentNode.insertBefore(wrap, card)
            wrap.appendChild(card)
            wrap.appendChild(button)
            added = true
        })
        if (added) paint()
    }

    document.body.appendChild(bar)
    bar.querySelector('button').addEventListener('click', function () { save([]) })
    var list = document.querySelector('.fonts-cnt')
    if (!list) return
    new MutationObserver(decorate).observe(list, { childList: true }) // cards arrive page by page
    decorate()
    paint()
    addEventListener('pageshow', paint) // coming back from /compare
})()
