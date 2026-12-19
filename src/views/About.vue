<script setup lang="ts">
import { Marked } from 'marked'
import readme from '../../README.md?raw'

// The README's own links are relative to the repository, so point them at it on GitHub
const repository = 'https://github.com/taisume/sifsim/blob/main/'

const markdown = new Marked({
    walkTokens(token) {
        if (token.type === 'link' && !/^([a-z]+:|#)/i.test(token.href)) {
            token.href = repository + token.href
        }
    },
})

const html = markdown
    .parse(readme, { async: false })
    .replace(/<a /g, '<a target="_blank" rel="noopener" ')
</script>

<template>
    <!-- eslint-disable-next-line vue/no-v-html -- the HTML comes from our own README -->
    <div class="mx-auto max-w-4xl" v-html="html" />
</template>

<style scoped>
:deep(h1) {
    @apply mb-4 text-2xl font-bold sm:text-3xl;
}

:deep(h2) {
    @apply mb-2 mt-8 text-xl font-semibold;
}

:deep(p) {
    @apply my-4 leading-relaxed;
}

:deep(a) {
    @apply underline;
}

:deep(ul) {
    @apply my-4 list-disc pl-6;
}

:deep(ol) {
    @apply my-4 list-decimal pl-6;
}

:deep(code) {
    @apply rounded bg-white/10 px-1 font-mono text-sm;
}

:deep(pre) {
    @apply my-4 overflow-x-auto rounded-md bg-white/5 p-4;
}

:deep(pre code) {
    @apply bg-transparent p-0;
}
</style>
