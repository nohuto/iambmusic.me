export default {
  extends: ['stylelint-config-recommended'],
  overrides: [
    {
      files: ['**/*.astro'],
      customSyntax: 'postcss-html',
      rules: {
        'selector-pseudo-class-no-unknown': [
          true,
          { ignorePseudoClasses: ['global'] },
        ],
      },
    },
  ],
  rules: {
    'no-descending-specificity': null,
  },
};
