---
# 数值只是格式示例，全部换成项目的实际值。项目已有变量文件时，这里只保留最常用的，并在正文写明变量文件路径。
version: alpha
name: 产品名称
description: 一两句话说明界面给人的印象，以及靠什么做到。
colors:
  bg-page: "#FFFFFF"
  bg-surface: "#F5F5F5"
  bg-raised: "#FFFFFF"
  text-primary: "#171717"
  text-secondary: "#5F5F5F"
  text-on-accent: "#FFFFFF"
  border-subtle: "#E5E5E5"
  border-strong: "#767676"
  accent-solid: "#1D4ED8"
  focus-ring: "#0067C0"
  danger-solid: "#B42318"
  warning-solid: "#8A4B0F"
  success-solid: "#0B8578"
typography:
  heading:
    fontFamily: "system-ui, sans-serif"
    fontSize: 20px
    fontWeight: 600
    lineHeight: 1.3
  body:
    fontFamily: "system-ui, sans-serif"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "system-ui, sans-serif"
    fontSize: 12px
    fontWeight: 400
    lineHeight: 1.4
rounded:
  control: 8px
  container: 12px
  full: 9999px
spacing:
  xs: 4px
  sm: 8px
  md: 16px
  lg: 32px
components:
  button-primary:
    backgroundColor: "{colors.accent-solid}"
    textColor: "{colors.text-on-accent}"
    typography: "{typography.body}"
    rounded: "{rounded.control}"
    height: 32px
  input:
    backgroundColor: "{colors.bg-raised}"
    textColor: "{colors.text-primary}"
    typography: "{typography.body}"
    rounded: "{rounded.control}"
    height: 32px
---

<!-- 使用时删除方括号里的提示和不适用的章节。推断出来、尚未确认的规则在行末标“（推断）”，有冲突的标“（待决定）”。 -->

# 产品名称

## Overview

- 谁在用、什么场景、用多久：[例如：运营每天处理几百条工单，整天开着]
- 密度：[紧凑、适中或宽松，以及理由]
- 明确不做的：[例如：不用渐变和装饰插画]
- 变量文件：[路径]；公共组件：[路径]

规则冲突时的先后：安全和无障碍，其次已有组件的行为，再次本文件，最后视觉偏好。

## Colors

| 变量 | 用在 | 不用在 |
|---|---|---|
| `accent-solid` | 每个视图唯一的主操作、当前选中 | 装饰、标题 |
| `text-secondary` | 辅助信息 | 必须读到的提示 |
| `danger-solid` | 失败、不可撤销的操作 | 普通强调 |

[深色模式的对应关系，或写明不支持。]

## Typography

[用几种字号和字重，各自用在哪里。中文强调用哪个字重。数字列是否用等宽数字。加载了哪些字体文件，没加载出来时用什么。正文一行多长。]

## Layout

- 组内间距 [8px]，组间间距 [32px]，页面边距 [24px]。
- 断点：[各宽度下布局怎么变]
- 页面骨架：[标题、主操作、筛选、内容分别在什么位置]
- 列表行高 [44px]，首屏至少能看到 [8] 行。

## Elevation & Depth

[哪些元素有阴影，哪些用边框，同一元素是否允许两者并用。]

## Shapes

[各尺寸圆角用在哪类元素上，嵌套时怎么计算。]

## Components

| 组件 | 路径 | 什么时候用 | 什么时候换别的 |
|---|---|---|---|
| [Button] | [src/components/button.tsx] | [主要和次要操作] | [导航用链接] |

[空、加载、报错状态分别用哪个组件。]

[动效：时长和曲线变量在哪里，哪些操作不加动画。]

## Do's and Don'ts

- 要：[写成能检查的句子]
- 不要：[写成能检查的句子，并附原因]

## 特例

| 位置 | 和规则的差异 | 理由 |
|---|---|---|
